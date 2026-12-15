// Gambit Forge, ported from Gambiteer (gambit/mod.rs) and upgraded with real
// human data:
//   1. build a natural trunk: moves real players choose (4.8M Lichess games),
//      the human move model where the games run out;
//   2. find moves that offer material the opponent can grab (static exchange),
//      screen them with a quick search, then check the best ones properly;
//   3. build the accepted and declined lines with Stockfish;
//   4. hunt traps after the offer with the human-data trap finder, so the
//      traps are ones people at the chosen level actually fall into;
//   5. name it (or find its real name), rate soundness / danger / surprise,
//      and count how often real players have ever reached it.
import { Board, WHITE, BLACK, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, kindOf, colorOf, mvFrom, mvTo, isCapture, isCastle, uci as uciOf, sqName, fileOf, rankOf, KIND_NAME, COLOR_NAME, START_FEN, plyLabel, movetext } from '../core/board.js';
import { human } from '../human/human.js';
import { enginePool } from '../engine/engines.js';
import { scoreCp, fmtScore } from '../engine/stockfish.js';
import { settledMaterial } from '../core/glance.js';
import { describe, compensation, ideaPhrase } from './explain.js';
import { scanTraps, addTrapToOpening } from './traps.js';
import { gambitName, seedOf } from '../rep/names.js';
import { nameAt, bookAt, isBook, nameForBoards } from '../rep/openings.js';
import { Opening } from '../rep/repertoire.js';
import { settings } from '../settings.js';

export const STYLES = {
  sound: { label: 'Sound', thr: 70, hint: 'Engine-approved: no worse than −0.7' },
  spicy: { label: 'Spicy', thr: 140, hint: 'Riskier, more traps: down to −1.4' },
  wild: { label: 'Wild', thr: 260, hint: 'Swindle weapons: down to −2.6' },
};
export const OFFERS = {
  pawn: { label: 'Pawns', max: 180 },
  exchange: { label: 'Up to the exchange', max: 260 },
  piece: { label: 'Pieces too', max: 380 },
};

export function verdict(e) {
  if (e >= -30) return ['Sound', 'the engine considers it fully playable'];
  if (e >= -80) return ['Playable', 'a small objective price for the initiative'];
  if (e >= -150) return ['Risky', 'objectively dubious, but dangerous to face over the board'];
  return ['Speculative', 'a swindle weapon: great in blitz, shaky against best defence'];
}

export function rng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { float: next, below: (n) => Math.floor(next() * Math.max(1, n)), chance: (p) => next() < p };
}

const relRank = (s, c) => (c === WHITE ? rankOf(s) : 7 - rankOf(s));
const stars = (v, cuts) => 1 + cuts.filter((c) => v >= c).length;
const persp = (cp, side) => (side === WHITE ? cp : -cp);

/** Does the move do something useful besides leaving material hanging? */
function constructive(pos, m) {
  const p = pos.piece(mvFrom(m));
  if (!p) return false;
  if (isCastle(m)) return true;
  const after = pos.made(m);
  if (after.inCheck()) return true;
  const k = kindOf(p), c = colorOf(p);
  if ((k === KNIGHT || k === BISHOP) && relRank(mvFrom(m), c) === 0) return true;
  if (k === PAWN && fileOf(mvFrom(m)) >= 2 && fileOf(mvFrom(m)) <= 5) return true;
  const val = [0, 100, 300, 300, 500, 900, 0];
  return after.attacksFrom(mvTo(m)).some((t) => { const q = after.piece(t); return q && colorOf(q) !== c && kindOf(q) !== KING && val[kindOf(q)] > Math.max(val[k], 200); });
}

/** Legal prefix of an engine line (UCI). */
function pvLegal(board, pv, n) {
  const b = board.clone();
  const out = [];
  for (const u of pv.slice(0, n)) { const m = b.parseUci(u); if (!m) break; out.push(uciOf(m)); b.make(m); if (!b.hasLegalMove()) break; }
  return out;
}
function boardAfterUci(ucis, start = Board.start()) {
  const b = start.clone();
  for (const u of ucis) { const m = b.parseUci(u); if (!m) return null; b.make(m); }
  b._undo = [];
  return b;
}
function sanText(ucis, start = Board.start()) {
  const b = start.clone();
  const s = [];
  for (const u of ucis) { const m = b.parseUci(u); if (!m) break; s.push(b.san(m)); b.make(m); }
  return movetext(s, 0);
}

/**
 * s: {side: 'white'|'black'|'either', start: [uci], style, offer, maxMove, count, onlyNew, needTrap, seed, band, depth, trapBudget}
 * cb: {onStatus(text), onProgress(0..1), onGambit(g), stale()}
 */
export async function forgeGambits(s, cb = {}) {
  const stale = cb.stale || (() => false);
  const pool = enginePool();
  const depth = s.depth || 14;
  const analyse = (b, d = depth, multipv = 1) => pool.analyse({ fen: b.fen(), depth: d, multipv, stale });
  const r = rng(s.seed);
  const seen = new Set();
  const spare = [];
  let found = 0, attempts = 0;
  const count = Math.max(1, s.count || 4);
  const maxAttempts = count * (s.needTrap ? 10 : 7) + 6;
  const base = [];
  { const b = Board.start(); for (const u of s.start || []) { const m = b.parseMove(u); if (!m) break; base.push(uciOf(m)); b.make(m); } }

  while (attempts < maxAttempts && found < count && !stale()) {
    attempts++;
    cb.onProgress?.(Math.max(found / count, (attempts / maxAttempts) * 0.5));
    const side = s.side === 'either' ? (r.chance(0.5) ? WHITE : BLACK) : s.side === 'black' ? BLACK : WHITE;
    const trunk = makeTrunk(base, side, s, r);
    if (!trunk) continue;
    const pos = boardAfterUci(trunk);
    if (!pos || pos.stm !== side || !pos.hasLegalMove() || pos.inCheck()) continue;
    cb.onStatus?.(`Looking for ${COLOR_NAME[side]} gambits after ${trunk.length ? sanText(trunk) : 'the first move'}…`);
    let cands;
    try { cands = await findCandidates(pos, side, s, r, analyse); } catch (e) { if (e?.cancelled) break; console.warn('forge', e); continue; }
    let used = 0;
    for (const c of cands) {
      if (used >= 2 || found >= count || stale()) break;
      const k = c.after.key();
      if (seen.has(k)) continue;
      seen.add(k);
      if (s.onlyNew && isBook(c.after)) continue;
      const offerTxt = plyLabel(trunk.length) + pos.san(c.m);
      cb.onStatus?.(`${offerTxt} looks promising. Building the lines and hunting for traps…`);
      let g;
      try { g = await develop(trunk, c, side, s, analyse, stale, (t) => cb.onStatus?.(`${offerTxt}: ${t}`)); } catch (e) { if (e?.cancelled) break; console.warn('forge develop', e); continue; }
      if (!g) continue;
      used++;
      if (s.needTrap && !g.traps.length && !g.acceptIsMistake) {
        cb.onStatus?.(`${offerTxt} works, but people rarely go wrong after it. Keeping it in reserve and looking for a trappier one…`);
        spare.push(g);
        continue;
      }
      found++;
      cb.onProgress?.(found / count);
      cb.onGambit?.(g);
    }
  }
  if (found < count && !stale()) {
    spare.sort((a, b) => b.evalOffer - a.evalOffer);
    for (const g of spare.slice(0, count - found)) { found++; cb.onGambit?.(g); }
  }
  cb.onProgress?.(1);
  return { attempts, found };
}

/** Moves real players make, up to a random ply of the right colour. */
function makeTrunk(base, side, s, r) {
  const trunk = base.slice();
  const b = boardAfterUci(trunk);
  if (!b) return null;
  const parity = side === WHITE ? 0 : 1;
  const minPly = Math.max(trunk.length, side === WHITE ? 2 : 1);
  const maxPly = Math.max(minPly, 2 * (s.maxMove || 6) - 1);
  const options = [];
  for (let p = minPly; p <= maxPly; p++) if (p % 2 === parity) options.push(p);
  if (!options.length) options.push(trunk.length % 2 === parity ? trunk.length : trunk.length + 1);
  const target = options[r.below(options.length)];
  const band = s.band ?? settings.band;
  while (trunk.length < target) {
    let pick = null;
    const counts = human.treeCounts(b, band);
    if (counts && counts.total > 0 && r.chance(0.92)) {
      const pool = counts.moves.filter((k) => k.n * 30 >= counts.total || k.n >= 12);
      if (pool.length) {
        const w = pool.map((k) => Math.pow(k.n, 0.85));
        let x = r.float() * w.reduce((a, v) => a + v, 0);
        pick = pool[pool.length - 1].move;
        for (let i = 0; i < pool.length; i++) { if (x < w[i]) { pick = pool[i].move; break; } x -= w[i]; }
      }
    }
    if (!pick) {
      // a natural move from the human model
      const d = human.distribution(b, { band, source: 'model' }).moves.slice(0, 4);
      if (!d.length) return null;
      const w = d.map((x) => Math.pow(x.p, 1.5));
      let x = r.float() * w.reduce((a, v) => a + v, 0);
      pick = d[d.length - 1].move;
      for (let i = 0; i < d.length; i++) { if (x < w[i]) { pick = d[i].move; break; } x -= w[i]; }
    }
    trunk.push(uciOf(pick));
    b.make(pick);
    if (!b.hasLegalMove()) return null;
  }
  return trunk;
}

async function findCandidates(pos, me, s, r, analyse) {
  const thr = (STYLES[s.style] || STYLES.spicy).thr;
  const maxOffer = (OFFERS[s.offer] || OFFERS.pawn).max;
  const base = pos.materialBalance(me);
  const nb = pos.nulled();
  const threatenedBefore = new Set(nb.legalMoves(true).filter((c) => nb.see(c) >= 80).map((c) => mvTo(c)));
  const pre = [];
  for (const m of pos.legalMoves()) {
    const p = pos.piece(mvFrom(m));
    if (!p) continue;
    const k = kindOf(p);
    if (k === KING && !isCastle(m)) continue;
    if (isCapture(m) && pos.see(m) >= -50) continue; // ordinary captures and trades are not gambits
    const a = pos.made(m);
    if (k !== PAWN && !isCastle(m) && relRank(mvTo(m), me) < relRank(mvFrom(m), me) && !a.inCheck()) continue; // retreats
    const useful = constructive(pos, m);
    const accepts = a.legalMoves(true).map((c) => ({ m: c, see: a.see(c) }))
      .filter((x) => x.see >= 80 && (mvTo(x.m) === mvTo(m) || (useful && !threatenedBefore.has(mvTo(x.m)))))
      .sort((x, y) => y.see - x.see);
    if (!accepts.length) continue;
    if (accepts[0].see > maxOffer) continue;
    pre.push({ m, a, accepts, offer: accepts[0].see, direct: accepts.some((x) => mvTo(x.m) === mvTo(m)) });
  }
  if (!pre.length) return [];
  const quick = await Promise.all(pre.map((x) => analyse(x.a, 8)));
  const keep = pre.map((x, i) => ({ x, sc: quick[i].lines[0] ? -scoreCp(quick[i].lines[0]) : -99999 }))
    .filter((k) => k.sc >= -(thr + 120)).sort((a, b) => b.sc - a.sc).slice(0, 5);
  if (!keep.length) return [];
  const d2 = Math.max(10, (s.depth || 14) - 2);
  const here = analyse(pos, d2);
  const deep = await Promise.all(keep.map(async ({ x }) => ({
    offer: await analyse(x.a, d2),
    accepts: await Promise.all(x.accepts.slice(0, 2).map(async (c) => ({ c, res: await analyse(x.a.made(c.m), d2) }))),
  })));
  const hereRes = await here;
  const bestHere = hereRes.lines[0] ? scoreCp(hereRes.lines[0]) : 0;
  const out = [];
  keep.forEach(({ x }, i) => {
    const d = deep[i];
    if (!d.offer.lines[0]) return;
    const evalOffer = -scoreCp(d.offer.lines[0]);
    let best = null;
    for (const { c, res } of d.accepts) {
      if (!res.lines[0]) continue;
      const sc = scoreCp(res.lines[0]); // the gambiteer is to move
      if (!best || sc < best.sc) best = { c, sc, pv: res.lines[0].pv };
    }
    if (!best) return;
    if (evalOffer < -thr) return;
    const afterAccept = x.a.made(best.c.m);
    if (afterAccept.materialBalance(me) > -80) return; // must really be behind after the capture
    if (!x.direct && evalOffer < -thr * 0.6) return;
    const acceptIsMistake = best.sc - evalOffer >= 150;
    if (!acceptIsMistake && best.sc < -thr - 20) return;
    const b2 = afterAccept.clone();
    for (const u of best.pv.slice(0, 8)) { const mm = b2.parseUci(u); if (!mm) break; b2.make(mm); }
    const deficit = base - settledMaterial(b2, me);
    const lossVsBest = Math.max(0, bestHere - evalOffer);
    let score = ((evalOffer + thr) / thr) * 3;
    if (deficit >= 80) score += 2;
    score += x.direct ? 1 : -1;
    score += (Math.min(x.offer, 330) / 100) * 0.4;
    score -= (lossVsBest / 100) * 0.5;
    score += r.float() * 0.6;
    out.push({ m: x.m, after: x.a, accepts: x.accepts, offerCp: x.offer, evalOffer, accept: best.c.m, evalAccept: best.sc, deficit, acceptIsMistake, direct: x.direct, score });
  });
  return out.sort((a, b) => b.score - a.score);
}

function materialWords(deficit) {
  if (deficit >= 80) { const n = Math.round(deficit / 100); return `${n} pawn${n === 1 ? '' : 's'} down`; }
  if (deficit <= -80) return 'ahead in material';
  return 'level in material';
}

/** Notes, arrows and marks for a whole line, with roles for the gambit moves. */
function annotate(ucis, roles) {
  const b = Board.start();
  const notes = {}, arrows = {}, marks = {};
  let prev = 0;
  ucis.forEach((u, i) => {
    const m = b.parseUci(u);
    if (!m) return;
    const role = roles[i] || { type: 'normal' };
    const d = describe(b, m, prev, role);
    notes[i + 1] = d.note;
    if (d.arrows?.length) arrows[i + 1] = d.arrows.slice(0, 2);
    if (['gambit', 'mistake', 'blunder'].includes(d.mark)) marks[i + 1] = d.mark;
    b.make(m);
    prev = m;
  });
  return { notes, arrows, marks };
}

async function develop(trunk, c, me, s, analyse, stale, status) {
  const thr = (STYLES[s.style] || STYLES.spicy).thr;
  const depth = s.depth || 14;
  const offerPly = trunk.length;
  const pos = boardAfterUci(trunk);
  const base = pos.materialBalance(me);
  const offerUci = uciOf(c.m);
  const prefix = [...trunk, offerUci];
  const myEval = (b, res) => (res.lines[0] ? persp(b.stm === WHITE ? scoreCp(res.lines[0]) : -scoreCp(res.lines[0]), me) : 0);

  // accepted line: the engine's best play for 9 plies after the capture
  const accB = c.after.made(c.accept);
  const accRes = await analyse(accB, depth + 2);
  if (stale()) return null;
  const acc = [...prefix, uciOf(c.accept), ...pvLegal(accB, accRes.lines[0]?.pv || [], 9)];
  // declined line: the best reply that does not take
  const acceptUcis = new Set(c.accepts.map((x) => uciOf(x.m)));
  const decRes = await analyse(c.after, depth, Math.min(c.accepts.length + 2, 5));
  if (stale()) return null;
  const decLine = decRes.lines.find((l) => l.pv.length && !acceptUcis.has(l.pv[0]));
  const dec = decLine ? { ucis: [...prefix, ...pvLegal(c.after, decLine.pv, 8)], evalMine: -scoreCp(decLine) } : null;
  const acceptMain = !c.acceptIsMistake || !dec;
  const main = acceptMain ? acc : dec.ucis;
  const end = boardAfterUci(main);
  const endRes = await analyse(end, depth);
  if (stale()) return null;
  const evalEnd = myEval(end, endRes);
  if (acceptMain && evalEnd < -(thr + 40)) return null; // the line goes downhill
  const plan = (() => {
    const pv = pvLegal(end, endRes.lines[0]?.pv || [], 4);
    if (!pv.length) return '';
    const b = end.clone();
    const sans = pv.map((u) => { const m = b.parseUci(u); const t = b.san(m); b.make(m); return t; });
    return `Likely continuation: ${movetext(sans, main.length)} (engine ${fmtScore(persp(evalEnd, me))}).`;
  })();

  // ideas
  const taker = kindOf(c.after.piece(mvFrom(c.accept)));
  const bait = kindOf(c.after.piece(mvTo(c.accept)));
  const baitFile = taker !== PAWN && bait === PAWN ? fileOf(mvTo(c.accept)) : null;
  const idea = ideaPhrase(end, me, baitFile);
  const comp = compensation(end, me);
  const deficitEnd = base - settledMaterial(end, me);

  // traps real players fall into after the offer
  status?.('hunting traps people really fall into…');
  const tmp = new Opening({ startFen: c.after.fen(), side: me === WHITE ? 'white' : 'black' });
  tmp.addLine('r', acc.slice(prefix.length));
  if (dec) tmp.addLine('r', dec.ucis.slice(prefix.length));
  const band = s.band ?? settings.band;
  const scan = await scanTraps({
    start: c.after, side: me === WHITE ? 'white' : 'black', band, op: tmp,
    maxPositions: s.trapBudget || 24, maxPlies: 10, depth: Math.min(depth, 13), stale,
  });
  if (stale()) return null;
  const traps = [];
  const seenPos = new Set();
  for (const t of scan.traps) { if (traps.length >= 3) break; if (seenPos.has(t.fen)) continue; seenPos.add(t.fen); traps.push(t); }

  // lines with notes
  const offeredKind = bait;
  let offered = `a ${KIND_NAME[offeredKind]}`;
  if (offeredKind === PAWN && c.deficit >= 180 && deficitEnd >= 180) offered = 'two pawns';
  else if (offeredKind === ROOK) offered = 'the exchange';
  else if (offeredKind === QUEEN) offered = 'the queen';
  const lines = [];
  {
    const roles = { [offerPly]: { type: 'offer', idea }, [offerPly + 1]: { type: acceptMain ? 'accept' : 'decline' } };
    const a = annotate(main, roles);
    const summary = `Final position: ${COLOR_NAME[me]} is ${materialWords(deficitEnd)} and the engine says ${fmtScore(persp(evalEnd, me))} (${verdict(evalEnd)[0].toLowerCase()}).${comp.length ? ' ' + comp.join(' ') : ''}`;
    lines.push({ title: acceptMain ? 'Gambit accepted' : 'Best play: the bait is declined', kind: 'main', ucis: main, ...a, at: offerPly + 1, summary });
  }
  if (acceptMain && dec) {
    const roles = { [offerPly]: { type: 'offer', idea }, [offerPly + 1]: { type: 'decline' } };
    const a = annotate(dec.ucis, roles);
    const dend = boardAfterUci(dec.ucis);
    const summary = `If declined, ${COLOR_NAME[me]} is ${materialWords(base - settledMaterial(dend, me))} and the engine gives ${fmtScore(persp(dec.evalMine, me))}. ${dec.evalMine >= -40 ? 'A comfortable game either way.' : 'Declining is a sensible practical choice for the opponent, so know this line.'}`;
    lines.push({ title: `If they decline: ${plyLabel(offerPly + 1)}${c.after.san(c.after.parseUci(dec.ucis[offerPly + 1]))}`, kind: 'declined', ucis: dec.ucis, ...a, at: offerPly + 2, summary });
  } else if (!acceptMain) {
    const punish = acc.length > offerPly + 2 ? plyLabel(offerPly + 2) + accB.san(accB.parseUci(acc[offerPly + 2])) : '';
    const roles = { [offerPly]: { type: 'offer', idea }, [offerPly + 1]: { type: 'mistake', punish, blunder: c.evalAccept - c.evalOffer >= 300 }, [offerPly + 2]: { type: 'punish' } };
    const a = annotate(acc, roles);
    a.marks[offerPly + 2] = c.evalAccept - c.evalOffer >= 300 ? 'blunder' : 'mistake';
    lines.push({ title: `Trap: ${plyLabel(offerPly + 1)}${c.after.san(c.accept)}?`, kind: 'trap', ucis: acc, ...a, at: offerPly + 2, summary: `Grabbing the bait is a mistake: ${COLOR_NAME[me]} gets a big advantage (${fmtScore(persp(c.evalAccept, me))}).` });
  }

  // name, history, ratings
  const boards = [];
  { const b = Board.start(); for (const u of trunk) { b.make(b.parseUci(u)); boards.push(b.clone()); } }
  const openingEntry = nameForBoards(boards);
  const named = nameAt(c.after);
  const inBook = isBook(c.after);
  const known = named || (inBook ? bookAt(c.after) : null);
  const square = sqName(mvTo(c.accept));
  const name = known && inBook ? known.name : gambitName(seedOf(`${c.after.fen()}#${s.seed}`), square);
  const raw = human.tree?.get(c.after.key());
  const games = raw ? raw.n.reduce((a, x) => a + x, 0) : 0;
  const crowd = human.distribution(c.after, { band });
  const takeRate = crowd.moves.filter((x) => acceptUcis.has(x.uci)).reduce((a, x) => a + x.p, 0);
  const sev = (t) => (t.payoff.type === 'mate' ? 5 : t.payoff.gain >= 450 ? 4 : t.payoff.type === 'material' ? 3 : 2);
  const danger = Math.max(c.acceptIsMistake ? 3 : 1, ...traps.map(sev));
  const surprise = known && /gambit/i.test(known.name) && inBook ? 1 : inBook ? 2 : games >= 200 ? 3 : games > 0 ? 4 : 5;
  const soundness = stars(Math.min(c.evalOffer, Math.max(c.evalAccept, c.evalOffer)), [-150, -80, -40, 0]);
  const [vLabel, vText] = verdict(c.evalOffer);
  const offerText = plyLabel(offerPly) + pos.san(c.m);
  const before = offerPly ? sanText(trunk) : 'the first move';
  let about = `After ${before}, ${COLOR_NAME[me]} plays ${offerText} and offers ${offered}. If it is taken, ${idea}. Engine verdict: ${vLabel.toLowerCase()}, ${vText}.`;
  if (c.acceptIsMistake) about += ' Even better: taking the bait is a mistake. The engine prefers declining, so the material is poisoned.';
  else if (!(c.deficit >= 80 && deficitEnd >= 80)) about += ' With best play the material usually comes back, so think of it as a temporary sacrifice that buys time.';
  about += known && inBook ? ` This position already has a name: ${known.name}.` : games ? ` Not in the named openings, and real players reached it in only ${games} of 4.8 million games.` : ' Not in the named openings, and not once in 4.8 million real games: it may well be new.';
  return {
    id: 'g' + c.after.hashHex(),
    seed: s.seed, name, side: me === WHITE ? 'white' : 'black', band,
    trunk, offerPly, offerUci, offerSan: pos.san(c.m), offerText, offered, square, offerCp: c.offerCp,
    evalOffer: c.evalOffer, evalAccept: c.evalAccept, evalEnd, deficitEnd, trueGambit: c.deficit >= 80 && deficitEnd >= 80,
    acceptIsMistake: !acceptMain, direct: c.direct, idea, comp, plan, about,
    tagline: `${COLOR_NAME[me]} offers ${offered} with ${offerText}: ${idea}.`,
    knownAs: known && inBook ? known.name : null, eco: known?.eco || openingEntry?.eco || null, opening: openingEntry?.name || null,
    games, takeRate, verdict: vLabel, lines, traps, soundness, danger, surprise, afterFen: c.after.fen(),
  };
}

/** A forged gambit as one of your openings: its lines with notes, then its traps. */
export function gambitToOpening(g) {
  const op = new Opening({ name: g.name, side: g.side, tags: ['gambit', g.eco].filter(Boolean), about: [g.about, ...g.comp.map((x) => '• ' + x), g.plan].filter(Boolean).join('\n'), mnemonic: g.tagline, source: 'forge' });
  for (const l of g.lines) {
    let id = 'r';
    for (let i = 0; i < l.ucis.length; i++) {
      const r = op.addMove(id, l.ucis[i]);
      if (!r) break;
      id = r.id;
      const n = op.node(id);
      const k = i + 1;
      if (k > g.offerPly && l.notes[k] && !n.comment) n.comment = l.notes[k];
      if (k > g.offerPly && l.arrows[k]?.length && !n.shapes.length) n.shapes = l.arrows[k];
    }
  }
  const path = [];
  let offerId = 'r';
  for (const u of [...g.trunk, g.offerUci]) { const ch = op.children(offerId).find((c) => c.uci === u); if (!ch) break; offerId = ch.id; path.push(ch); }
  const offer = op.node(offerId);
  if (offer && offerId !== 'r') {
    if (!offer.tags.includes('gambit')) offer.tags.push('gambit');
    if (!offer.nags.length) offer.nags = [g.soundness >= 4 ? 1 : 5];
    offer.comment = g.lines[0].notes[g.offerPly + 1] || offer.comment;
    if (g.lines[0].arrows[g.offerPly + 1]?.length) offer.shapes = g.lines[0].arrows[g.offerPly + 1];
    for (const t of g.traps) addTrapToOpening(op, offerId, t);
  }
  op.cursor = offerId;
  return op;
}

export { START_FEN };
