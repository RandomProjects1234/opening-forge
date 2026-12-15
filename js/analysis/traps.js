// Human-like trap finder.
//
// A trap is a move that real players at your level actually play (how often
// comes from millions of Lichess games, or the human move model where the data
// runs out) that Stockfish says is a mistake, and that you can punish with a
// short, forcing line. Like the classic hand-made traps, the best ones are
// double: the punishing move invites a second, even worse natural reply
// (Legal's mate: 6.Nxe5! and most people grab the queen with 6...Bxd1??).
//
// We walk the tree of likely games from a start position, best-first by how
// likely each position is:
//   * on the opponent's turn we follow the moves people really choose,
//     weighted by how often they choose them (reach probability), and test
//     every popular move: quick engine screen, full check, then how people at
//     this level answer the punishing move (expected result over their replies);
//   * on your turn we follow your repertoire, or the engine's top moves plus
//     the most popular sound move (more freedom with a higher risk setting).
// Traps are ranked by expected payoff: reach x fall rate x win-chance swing.
import { WHITE, BLACK, uci as uciOf, sqName, mvTo } from '../core/board.js';
import { human } from '../human/human.js';
import { enginePool } from '../engine/engines.js';
import { scoreCp, winProb } from '../engine/stockfish.js';
import { settledMaterial } from '../core/glance.js';
import { sacrificeSize } from './classify.js';
import { describe, gainPhrase } from './explain.js';
import { trapName, seedOf } from '../rep/names.js';
import { settings } from '../settings.js';

export const RISK = {
  safe: { label: 'Safe', loss: 0.03, hint: 'Only sound moves for you' },
  spicy: { label: 'Spicy', loss: 0.08, hint: 'Allow slightly worse but trappy moves' },
  wild: { label: 'Wild', loss: 0.16, hint: 'Anything that works against humans' },
};

/**
 * opts: {start: Board, side: 'white'|'black' (the trap setter), band, op (Opening, to follow your moves),
 *        source ('auto'|'personal'|'model'), maxPlies, minFall, minDrop, maxLen, risk, depth, maxPositions, minReach,
 *        onTrap(trap), onPitfall(p), onProgress({done, queued, traps, max}), stale()}
 * Resolves {traps (best first), pitfalls, positions}.
 */
export async function scanTraps(opts) {
  const start = opts.start.clone();
  const me = opts.side === 'black' ? BLACK : WHITE;
  const band = opts.band ?? settings.band;
  const source = opts.source || 'auto';
  const depth = opts.depth || settings.trapDepth || 14;
  const quick = Math.max(8, Math.min(11, depth - 3));
  const maxPlies = opts.maxPlies || settings.trapScanPlies || 14;
  const minFall = opts.minFall ?? settings.trapMinFall ?? 0.06;
  const minDrop = opts.minDrop ?? settings.trapMinDrop ?? 0.15;
  const maxLen = opts.maxLen || settings.trapMaxLen || 9;
  const risk = RISK[opts.risk || settings.trapRisk] || RISK.spicy;
  const maxPositions = opts.maxPositions || 100;
  const minReach = opts.minReach ?? 0.003;
  const stale = opts.stale || (() => false);
  const pool = enginePool();
  const analyse = (b, d = depth, multipv = 1) => pool.analyse({ fen: b.fen(), depth: d, multipv, stale });
  const crowdAt = (b, prev) => human.distribution(b, { band, prev, source });
  // the trap setter's win chance from an engine line; `mine`: the setter is to move in that position
  const winOf = (line, mine) => winProb(mine ? scoreCp(line) : -scoreCp(line));

  const traps = [], pitfalls = [];
  const seen = new Set(), expanded = new Set();
  const queue = [{ board: start, line: [], reach: 1, prio: 1, ply: 0, prev: '', known: null }];
  let done = 0;
  const progress = () => opts.onProgress?.({ done, queued: queue.length, traps: traps.length, max: maxPositions });

  const repMoves = (b) => {
    if (!opts.op) return [];
    const out = [];
    for (const id of opts.op.findByKey(b.key())) for (const c of opts.op.node(id).children) { const u = opts.op.node(c).uci; if (!out.includes(u)) out.push(u); }
    return out;
  };

  while (queue.length && done < maxPositions && !stale()) {
    let bi = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].prio > queue[bi].prio) bi = i;
    const node = queue.splice(bi, 1)[0];
    const key = node.board.key();
    if (expanded.has(key)) continue;
    expanded.add(key);
    if (!node.board.hasLegalMove()) continue;
    done++;
    progress();
    try {
      if (node.board.stm === me) await myTurn(node);
      else await theirTurn(node);
    } catch (e) { if (e?.cancelled) break; console.warn('trap scan', e); }
  }
  progress();
  traps.sort((a, b) => b.value - a.value);
  return { traps, pitfalls, positions: done };

  async function myTurn(node) {
    const b = node.board;
    const res = await analyse(b, depth, 2);
    if (stale() || !res.lines.length) return;
    const bestWin = winOf(res.lines[0], true);
    const crowd = crowdAt(b, node.prev);
    const options = [];
    const add = (u, w) => { if (u && !options.some((o) => o.uci === u)) options.push({ uci: u, w, line: res.lines.find((l) => l.pv[0] === u) || null }); };
    const rep = repMoves(b);
    if (rep.length) rep.forEach((u, i) => add(u, i ? 0.7 : 1));
    else {
      add(res.lines[0].pv[0], 1);
      const second = res.lines[1];
      if (second && bestWin - winOf(second, true) <= risk.loss) add(second.pv[0], 0.6);
      // the move people at this level play most, when it is sound enough for the chosen risk
      const pop = crowd.moves.find((x) => x.p >= 0.15 && !options.some((o) => o.uci === x.uci));
      if (pop) {
        const r = await analyse(b.made(pop.move), quick);
        if (stale()) return;
        if (r.lines.length && bestWin - winOf(r.lines[0], false) <= risk.loss) add(pop.uci, 0.8);
      }
    }
    // pitfalls: moves people at this level often play here that lose
    for (const x of crowd.moves.filter((y) => y.p >= 0.1 && !options.some((o) => o.uci === y.uci)).slice(0, 3)) {
      const after = b.made(x.move);
      if (!after.hasLegalMove()) continue;
      const q = await analyse(after, quick);
      if (stale()) return;
      if (!q.lines.length || bestWin - winOf(q.lines[0], false) < minDrop * 0.7) continue;
      const r = await analyse(after, depth);
      if (stale() || !r.lines.length) return;
      const w = winOf(r.lines[0], false);
      if (bestWin - w < minDrop) continue;
      const pf = { setup: node.line.slice(), fen: b.fen(), move: x.uci, san: b.san(x.move), p: x.p, n: x.n, drop: bestWin - w, refute: r.lines[0].pv.slice(0, 4), reach: node.reach, startFen: start.fen() };
      pitfalls.push(pf);
      opts.onPitfall?.(pf);
    }
    if (node.ply + 1 >= maxPlies) return;
    for (const o of options) {
      const m = b.parseUci(o.uci);
      if (!m) continue;
      const known = o.line && o.line.pv.length > 1 ? { win: winOf(o.line, true), best: o.line.pv[1] } : null;
      queue.push({ board: b.made(m), line: [...node.line, uciOf(m)], reach: node.reach, prio: node.prio * o.w, ply: node.ply + 1, prev: uciOf(m), known });
    }
  }

  async function theirTurn(node) {
    const b = node.board;
    const crowd = crowdAt(b, node.prev);
    let winBest, bestUci;
    if (node.known) ({ win: winBest, best: bestUci } = node.known);
    else {
      const res = await analyse(b, depth);
      if (stale() || !res.lines.length) return;
      winBest = winOf(res.lines[0], false);
      bestUci = res.lines[0].pv[0];
    }
    const cands = crowd.moves.filter((x) => x.p >= minFall && x.uci !== bestUci).slice(0, 6);
    const trapMoves = new Set();
    await Promise.all(cands.map(async (x) => {
      const t = await testBait(node, b, x, winBest, crowd);
      if (!t) return;
      trapMoves.add(x.uci);
      if (seen.has(t.sig)) return;
      seen.add(t.sig);
      traps.push(t);
      opts.onTrap?.(t);
    }));
    if (node.ply + 1 >= maxPlies) return;
    // keep walking the likely replies (a trap ends its branch: that game is decided)
    let covered = 0;
    for (const x of crowd.moves.slice(0, 6)) {
      if (covered >= 0.92) break;
      covered += x.p;
      if (x.p < 0.04 || trapMoves.has(x.uci)) continue;
      const reach = node.reach * x.p;
      if (reach < minReach) continue;
      queue.push({ board: b.made(x.move), line: [...node.line, x.uci], reach, prio: node.prio * x.p, ply: node.ply + 1, prev: x.uci, known: null });
    }
  }

  async function testBait(node, b, x, winBest, crowd) {
    const after = b.made(x.move);
    if (!after.hasLegalMove()) return null;
    const q = await analyse(after, quick);
    if (stale() || !q.lines.length) return null;
    if (winOf(q.lines[0], true) - winBest < minDrop * 0.3) return null;
    const r = await analyse(after, depth);
    if (stale() || !r.lines.length || !r.lines[0].pv.length) return null;
    const main = r.lines[0];
    const winAfter = winOf(main, true);
    if (winAfter - winBest < minDrop * 0.3) return null;
    const greed = await followUp(after, main, winAfter);
    if (stale()) return null;
    const practical = Math.max(winAfter, greed ? greed.practical : 0);
    if (practical - winBest < minDrop || practical < 0.6) return null;
    return buildTrap(node, b, x, after, main, winBest, winAfter, practical, greed, crowd);
  }

  /**
   * How do people at this level answer the punishing move? Returns the expected
   * win chance over their replies, and the most profitable natural reply that
   * loses even more (the "greedy" line), checked at full depth.
   */
  async function followUp(after, main, winAfter) {
    const sting = after.parseUci(main.pv[0]);
    if (!sting) return null;
    const a2 = after.made(sting);
    if (!a2.hasLegalMove()) return null;
    const replies = crowdAt(a2, uciOf(sting));
    let exp = 0, mass = 0, pick = null;
    for (const y of replies.moves.slice(0, 4)) {
      if (y.p < 0.05) break;
      const a3 = a2.made(y.move);
      let w;
      if (!a3.hasLegalMove()) w = a3.inCheck() ? 0 : 0.5;
      else {
        const r3 = await analyse(a3, quick);
        if (stale() || !r3.lines.length) return null;
        w = winOf(r3.lines[0], true);
      }
      exp += y.p * w;
      mass += y.p;
      const score = y.p * (w - winAfter);
      if (y.uci !== main.pv[1] && w - winAfter >= 0.12 && (!pick || score > pick.score)) pick = { y, a3, score };
    }
    const practical = exp + Math.max(0, 1 - mass) * winAfter;
    const defP = replies.moves.find((y) => y.uci === main.pv[1])?.p ?? 0;
    if (!pick || !pick.a3.hasLegalMove()) return { practical, defP };
    const r = await analyse(pick.a3, depth);
    if (stale() || !r.lines.length || !r.lines[0].pv.length) return { practical, defP };
    const line = r.lines[0];
    const win = winOf(line, true);
    if (win - winAfter < 0.1) return { practical, defP };
    const pay = payoff(pick.a3, line.pv, me, maxLen, line);
    // only worth showing as its own line when it really decides the game
    if (pay.type !== 'mate' && pay.type !== 'material' && win - winAfter < 0.2) return { practical, defP };
    return { practical, defP, reply: pick.y.uci, replySan: a2.san(pick.y.move), p: pick.y.p, n: pick.y.n, fromData: replies.source, win, pay };
  }

  function buildTrap(node, b, x, after, main, winBest, winAfter, practical, greed, crowd) {
    const pay = payoff(after, main.pv, me, maxLen, main);
    // show at least the best defence and your follow-up, unless it is already mate
    if (pay.type !== 'mate' && pay.line.length < 3 && main.pv.length >= 3) pay.line = main.pv.slice(0, 3);
    const sting = after.parseUci(main.pv[0]);
    const sac = sting ? sacrificeSize(after, sting) : 0;
    const raw = human.tree?.get(b.key());
    const rawMove = raw?.moves.find((mm) => mm.m === (x.move & 0x7fff));
    let realScore = null, realN = 0;
    if (rawMove) {
      let sc = 0, sn = 0;
      rawMove.c.forEach((c, q) => { realN += c; if (rawMove.s[q] !== null) { sc += rawMove.s[q] * c; sn += c; } });
      realScore = sn ? sc / sn : null; // the score of the people who played the bait
    }
    const seed = seedOf(b.fen() + x.uci);
    // quick, decisive punishments make the best traps
    const g = greed && greed.reply ? greed : null;
    const len = Math.min(pay.line.length, g ? g.pay.line.length + 2 : 99);
    const kind = (p) => (p.type === 'mate' ? 1.3 : p.type === 'material' ? 1.15 : 1);
    const quality = (1 / (1 + 0.08 * Math.max(0, len - 3))) * Math.max(kind(pay), g ? kind(g.pay) : 1);
    const t = {
      id: 't' + seed.toString(36).slice(0, 10),
      sig: after.key() + '|' + main.pv[0],
      startFen: start.fen(),
      side: me === WHITE ? 'white' : 'black',
      setup: node.line.slice(),
      fen: b.fen(),
      bait: x.uci,
      baitSan: b.san(x.move),
      fall: x.p,
      games: x.n || 0,
      fromData: crowd.source,
      reach: node.reach,
      winBefore: winBest,
      winAfter,
      practical,
      swing: practical - winBest,
      engineSwing: winAfter - winBest,
      value: node.reach * x.p * (practical - winBest) * quality,
      cpAfter: scoreCp(main),
      punish: pay.line,
      payoff: pay,
      stingSac: sac,
      stingSan: sting ? after.san(sting) : '',
      greed: g,
      defP: greed?.defP ?? null,
      realScore,
      realN,
      band,
      name: trapName(seed, sting ? sqName(mvTo(sting)) : ''),
    };
    t.story = story(b, x.move, after, t);
    return t;
  }
}

/**
 * Walk an engine line from `after` (the setter to move) until the payoff is in
 * the bag: mate, or material won (settled, so pending recaptures count) of at
 * least a piece, else the best gain within the length limit.
 * Returns {type: 'mate'|'material'|'pawn'|'attack', gain, line, mateIn?}
 */
export function payoff(after, pv, me, maxLen, line) {
  const b = after.clone();
  const base = b.materialBalance(me);
  let best = { type: 'attack', gain: 0, len: Math.min(pv.length, 3) };
  for (let i = 0; i < pv.length && i < maxLen; i++) {
    const m = b.parseUci(pv[i]);
    if (!m) break;
    b.make(m);
    if (b.isCheckmate()) return { type: 'mate', gain: 10000, line: pv.slice(0, i + 1), mateIn: Math.ceil((i + 1) / 2) };
    if (b.stm !== me) {
      const gain = settledMaterial(b, me) - base;
      if (gain >= 200) return { type: 'material', gain, line: pv.slice(0, i + 1) };
      if (gain > best.gain + 40) best = { type: gain >= 80 ? 'pawn' : 'attack', gain, len: i + 1 };
    }
  }
  if (line && line.mate > 0 && line.mate * 2 - 1 <= maxLen + 4) {
    return { type: 'mate', gain: 10000, line: pv.slice(0, Math.min(pv.length, line.mate * 2 - 1)), mateIn: line.mate };
  }
  return { ...best, line: pv.slice(0, Math.max(1, Math.min(best.len, maxLen))) };
}

const whatOf = (pay) => (pay.type === 'mate' ? `mate in ${pay.mateIn}` : pay.type === 'material' ? gainPhrase(pay.gain).replace(/^wins /, '') : pay.type === 'pawn' ? 'a pawn and a big lead' : 'a big attack');
const resultOf = (pay) => (pay.type === 'mate' ? 'it is mate.' : pay.type === 'attack' ? 'the attack is crushing.' : `you win ${whatOf(pay)}.`);
const crowdText = (p, src) => (src === 'tree' || src === 'mixed' || src === 'personal' ? `${Math.round(p * 100)}% of players at this level play it.` : `The human move model expects about ${Math.round(p * 100)}% to play it.`);

function walkNotes(from, moves, prevMove, pay, notes) {
  const b = from.clone();
  let prev = prevMove;
  for (let i = 0; i < moves.length; i++) {
    const m = b.parseUci(moves[i]);
    if (!m) break;
    const last = i === moves.length - 1;
    const role = last ? { type: 'trapEnd', result: resultOf(pay) } : i === 0 ? { type: 'punish' } : { type: 'normal' };
    const d = describe(b, m, prev, role);
    notes.push({ uci: moves[i], note: d.note, arrows: d.arrows });
    b.make(m);
    prev = m;
  }
}

/** Teaching notes for the bait, the punishment, and the greedy follow-up. */
export function story(before, baitMove, after, t) {
  const bait = describe(before, baitMove, 0, { type: 'mistake', blunder: t.engineSwing >= 0.3, punish: t.stingSan || 'a strong reply', crowd: crowdText(t.fall, t.fromData) });
  const notes = [{ uci: uciOf(baitMove), note: bait.note, arrows: bait.arrows }];
  walkNotes(after, t.punish, baitMove, t.payoff, notes);
  let greedNotes = null;
  if (t.greed) {
    const sting = after.parseUci(t.punish[0]);
    const a2 = after.made(sting);
    const gm = a2.parseUci(t.greed.reply);
    const a3 = a2.made(gm);
    const first = a3.parseUci(t.greed.pay.line[0]);
    const gd = describe(a2, gm, sting, { type: 'mistake', blunder: true, punish: first ? a3.san(first) : 'a crushing reply', crowd: crowdText(t.greed.p, t.greed.fromData) });
    greedNotes = [{ uci: t.greed.reply, note: gd.note, arrows: gd.arrows }];
    walkNotes(a3, t.greed.pay.line, gm, t.greed.pay, greedNotes);
  }
  return { notes, greedNotes, what: whatOf(t.payoff), greedWhat: t.greed ? whatOf(t.greed.pay) : null };
}

/**
 * Practical move choice (expectimax against humans): for each candidate move,
 * the expected win chance when the opponent replies the way real players do.
 * Returns [{uci, san, engine (win chance), practical (expected win chance), traps (share of replies that blunder)}] best first.
 */
export async function practicalMoves(board, opts = {}) {
  const band = opts.band ?? settings.band;
  const depth = opts.depth || 12;
  const pool = enginePool();
  const stale = opts.stale || (() => false);
  const analyse = (b, multipv = 1) => pool.analyse({ fen: b.fen(), depth, multipv, stale });
  const res = await analyse(board, opts.candidates || 4);
  const cands = res.lines.map((l) => l.pv[0]).filter(Boolean);
  const dist0 = human.distribution(board, { band, source: opts.source });
  for (const x of dist0.moves.slice(0, 3)) if (x.p >= 0.1 && !cands.includes(x.uci)) cands.push(x.uci);
  const out = [];
  for (const u of cands) {
    const m = board.parseUci(u);
    if (!m) continue;
    const after = board.made(m);
    if (!after.hasLegalMove()) { const w = after.inCheck() ? 1 : 0.5; out.push({ uci: u, san: board.san(m), engine: w, practical: w, traps: 0 }); continue; }
    const base = await analyse(after, 1);
    const engine = 1 - winProb(scoreCp(base.lines[0]));
    const dist = human.distribution(after, { band, prev: u, source: opts.source });
    let exp = 0, mass = 0, traps = 0;
    for (const x of dist.moves.slice(0, 6)) {
      if (x.p < 0.03) break;
      const a2 = after.made(x.move);
      let w;
      if (!a2.hasLegalMove()) w = a2.inCheck() ? 0 : 0.5;
      else { const r = await analyse(a2, 1); w = winProb(scoreCp(r.lines[0])); }
      if (w - engine >= 0.2) traps += x.p;
      exp += x.p * w;
      mass += x.p;
    }
    out.push({ uci: u, san: board.san(m), engine, practical: exp + (1 - mass) * engine, traps });
    if (stale()) break;
  }
  return out.sort((a, b) => b.practical - a.practical);
}

/**
 * Put a found trap into an opening below node `startId`: setup, the bait
 * (tagged as a trap), the punishment, and the greedy follow-up as a branch
 * (first, when people choose it more often than the best defence).
 * Returns the bait node id.
 */
export function addTrapToOpening(op, startId, t) {
  let id = startId;
  for (const u of t.setup) { const r = op.addMove(id, u); if (!r) return null; id = r.id; }
  const r = op.addMove(id, t.bait);
  if (!r) return null;
  const baitId = r.id;
  const bn = op.node(baitId);
  if (!bn.tags.includes('trap')) bn.tags.push('trap');
  if (!bn.comment) bn.comment = t.story.notes[0].note;
  if (!bn.nags.length) bn.nags = [t.engineSwing >= 0.3 ? 4 : 2];
  const putLine = (fromId, moves, notes, offset, firstNag) => {
    let cur = fromId;
    for (let i = 0; i < moves.length; i++) {
      const rr = op.addMove(cur, moves[i]);
      if (!rr) break;
      cur = rr.id;
      const n = op.node(cur);
      const note = notes[i + offset];
      if (note && !n.comment) n.comment = note.note;
      if (i === 0 && firstNag && !n.nags.length) n.nags = [firstNag];
      if (i === 0 && note?.arrows?.length && !n.shapes.length) n.shapes = note.arrows.slice(0, 2);
    }
    return cur;
  };
  const stingR = op.addMove(baitId, t.punish[0]);
  if (!stingR) return baitId;
  const stingId = stingR.id;
  const sn = op.node(stingId);
  if (!sn.comment) sn.comment = t.story.notes[1]?.note || '';
  if (!sn.nags.length) sn.nags = [t.stingSac >= 200 ? 3 : 1];
  if (t.story.notes[1]?.arrows?.length && !sn.shapes.length) sn.shapes = t.story.notes[1].arrows.slice(0, 2);
  const mainRest = () => putLine(stingId, t.punish.slice(1), t.story.notes, 2, 0);
  const greedLine = () => {
    const g = op.addMove(stingId, t.greed.reply);
    if (!g) return;
    const gn = op.node(g.id);
    if (!gn.tags.includes('trap')) gn.tags.push('trap');
    if (!gn.comment) gn.comment = t.story.greedNotes[0].note;
    if (!gn.nags.length) gn.nags = [4];
    putLine(g.id, t.greed.pay.line, t.story.greedNotes, 1, 1);
  };
  if (t.greed && t.greed.p > (t.defP ?? 0)) { greedLine(); mainRest(); } else { mainRest(); if (t.greed) greedLine(); }
  op.touch();
  return baitId;
}

/**
 * The trap as numbered SAN parts: [{text, kind: setup|bait|sting|reply|punish|greed, uci}].
 * With opts.greed, the line runs bait, sting, greedy reply, then its punishment.
 */
export function trapLine(t, startBoard, opts = {}) {
  const b = startBoard.clone();
  const parts = [];
  let ply = (b.fullmove - 1) * 2 + (b.stm === WHITE ? 0 : 1);
  let needNum = true;
  const push = (u, kind) => {
    const m = b.parseUci(u);
    if (!m) return false;
    const num = ply % 2 === 0 ? `${ply / 2 + 1}.` : needNum ? `${(ply - 1) / 2 + 1}...` : '';
    parts.push({ text: num + b.san(m), kind, uci: u });
    b.make(m);
    ply++;
    needNum = false;
    return true;
  };
  for (const u of t.setup) push(u, 'setup');
  push(t.bait, 'bait');
  if (opts.greed && t.greed) {
    push(t.punish[0], 'sting');
    needNum = true;
    push(t.greed.reply, 'greed');
    t.greed.pay.line.forEach((u, i) => push(u, i % 2 === 0 ? 'punish' : 'reply'));
  } else t.punish.forEach((u, i) => push(u, i === 0 ? 'sting' : i % 2 === 0 ? 'punish' : 'reply'));
  return parts;
}

/** The moves (uci) and per-ply notes/arrows/marks for showing a trap in a line player. */
export function trapShow(t, greed = false) {
  const moves = [...t.setup, t.bait];
  const notes = {}, arrows = {}, marks = {};
  const k0 = t.setup.length + 1;
  const put = (k, n) => { if (!n) return; notes[k] = n.note; if (n.arrows?.length) arrows[k] = n.arrows.slice(0, 2); };
  put(k0, t.story.notes[0]);
  marks[k0] = t.engineSwing >= 0.3 ? 'blunder' : 'mistake';
  moves.push(t.punish[0]);
  put(k0 + 1, t.story.notes[1]);
  marks[k0 + 1] = t.stingSac >= 200 ? 'brilliant' : 'great';
  if (greed && t.greed) {
    moves.push(t.greed.reply);
    put(k0 + 2, t.story.greedNotes[0]);
    marks[k0 + 2] = 'blunder';
    t.greed.pay.line.forEach((u, i) => { moves.push(u); put(k0 + 3 + i, t.story.greedNotes[i + 1]); });
  } else {
    t.punish.slice(1).forEach((u, i) => { moves.push(u); put(k0 + 2 + i, t.story.notes[i + 2]); });
  }
  return { moves, notes, arrows, marks, at: k0 }; // open on the bait, with its note
}
