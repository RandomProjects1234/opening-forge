// Plain-English teaching notes for moves, ported from Gambiteer's
// gambit/explain.rs: what a move does (develops, captures, forks, pins,
// threatens mate...), its role in a gambit or trap, and what compensation the
// gambiteer has at the end of a line.
import {
  WHITE, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, VALUE, KIND_NAME, COLOR_NAME, CASTLE_WK, CASTLE_WQ, CASTLE_BK, CASTLE_BQ,
  colorOf, kindOf, makePiece, mvFrom, mvTo, mvPromo, isCapture, isEp, isCastle, sqName, fileOf, rankOf, makeSq, encode, F_CAPTURE,
} from '../core/board.js';
import { breakdown } from '../core/glance.js';

const FILE_L = 'abcdefgh';
const capFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const lowerFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const pieceOn = (k, s) => `the ${KIND_NAME[k]} on ${sqName(s)}`;
const pick = (seed, opts) => opts[Math.abs(seed) % opts.length];
const joinAnd = (items) => (items.length <= 1 ? items.join('') : items.length === 2 ? `${items[0]} and ${items[1]}` : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** Gather everything worth saying about move m played in `before`. */
export function facts(before, m, prev) {
  const f = { from: mvFrom(m), to: mvTo(m), targets: [] };
  const p = before.sq[mvFrom(m)];
  if (!p) return f;
  const mover = colorOf(p), them = mover ^ 1;
  const after = before.made(m);
  f.mover = mover;
  f.kind = kindOf(p);
  f.captured = isEp(m) ? PAWN : before.sq[mvTo(m)] ? kindOf(before.sq[mvTo(m)]) : 0;
  f.recapture = !!f.captured && !!prev && mvTo(prev) === mvTo(m) && isCapture(prev);
  f.check = after.inCheck();
  const hasMoves = after.hasLegalMove();
  f.mate = f.check && !hasMoves;
  f.stalemate = !f.check && !hasMoves;
  f.castle = isCastle(m) ? ((mvTo(m) & 7) === 6 ? 'king' : 'queen') : null;
  f.promo = mvPromo(m);
  const back = mover === WHITE ? 0 : 7;
  f.develops = (f.kind === KNIGHT || f.kind === BISHOP) && rankOf(mvFrom(m)) === back;
  f.center = f.kind === PAWN && [26, 27, 28, 29, 34, 35, 36, 37].includes(mvTo(m));
  f.see = f.captured ? before.see(m) : 0;
  f.kingWalk = f.kind === KING && !f.castle;
  const rights = (b, c) => (c === WHITE ? b.castling & (CASTLE_WK | CASTLE_WQ) : b.castling & (CASTLE_BK | CASTLE_BQ));
  f.lostCastling = !f.castle && rights(before, mover) !== 0 && rights(after, mover) === 0;
  if (f.mate) return f;

  const placed = after.sq[mvTo(m)] || p;
  const attAfter = after.attacksFrom(mvTo(m));
  const attBefore = new Set(before.attacksFrom(mvFrom(m)));
  for (const t of attAfter) {
    const q = after.sq[t];
    if (!q || colorOf(q) !== them || kindOf(q) === KING) continue;
    if (attBefore.has(t) && kindOf(placed) === kindOf(p)) continue;
    const defended = after.attackers(t, them).length > 0;
    const valuable = VALUE[kindOf(q)] > VALUE[kindOf(placed)] || !defended;
    if (valuable && VALUE[kindOf(q)] >= 100) f.targets.push([kindOf(q), t, !defended]);
  }
  f.targets.sort((a, c) => VALUE[c[0]] - VALUE[a[0]]);
  const strong = f.targets.filter((t) => VALUE[t[0]] >= 300 && (VALUE[t[0]] > VALUE[kindOf(placed)] || t[2])).length;
  f.fork = strong + (f.check ? 1 : 0) >= 2;

  // pins by the moved piece
  const pk = kindOf(placed);
  if (pk === BISHOP || pk === ROOK || pk === QUEEN) {
    const dirs = pk === BISHOP ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : pk === ROOK ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
    outer: for (const [df, dr] of dirs) {
      let nf = fileOf(mvTo(m)) + df, nr = rankOf(mvTo(m)) + dr;
      let first = null;
      while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
        const s = nr * 8 + nf, q = after.sq[s];
        if (q) {
          if (colorOf(q) !== them) break;
          if (!first) {
            if (kindOf(q) === KING || kindOf(q) === PAWN) break;
            first = [kindOf(q), s];
          } else {
            if (kindOf(q) === KING || VALUE[kindOf(q)] > VALUE[first[0]]) { f.pin = [first[0], first[1], kindOf(q)]; break outer; }
            break;
          }
        }
        nf += df; nr += dr;
      }
    }
  }
  // discovered attacks
  for (let s = 0; s < 64; s++) {
    if (s === mvTo(m)) continue;
    const q = after.sq[s];
    if (!q || colorOf(q) !== mover || ![BISHOP, ROOK, QUEEN].includes(kindOf(q))) continue;
    const old = new Set(before.attacksFrom(s));
    for (const t of after.attacksFrom(s)) {
      if (old.has(t)) continue;
      const v = after.sq[t];
      if (v && colorOf(v) === them) {
        if (kindOf(v) === KING) f.discoveredCheck = true;
        else if (VALUE[kindOf(v)] >= 300 && !f.discovered) f.discovered = [s, kindOf(v), t];
      }
    }
  }
  // threats: what could the mover do if it were their turn again?
  if (!f.check) {
    const nb = after.nulled();
    const legal = nb.legalMoves();
    for (const mv of legal) {
      const c = nb.made(mv);
      if (c.inCheck() && !c.hasLegalMove()) { f.mateThreat = [nb.san(mv), mv]; break; }
    }
    if (!f.mateThreat) {
      let oldBest = 0;
      for (const x of before.legalCaptures()) oldBest = Math.max(oldBest, before.see(x));
      let best = null;
      for (const mv of legal) {
        if (!isCapture(mv)) continue;
        const g = nb.see(mv);
        if (g >= 150 && (!best || g > best[0])) best = [g, mv];
      }
      if (best && best[0] > oldBest + 50) {
        const v = nb.sq[mvTo(best[1])];
        if (v) f.winThreat = [kindOf(v), mvTo(best[1]), best[1]];
      }
    }
  }
  if (before.hangingValue(mvFrom(m)) > 0 && after.hangingValue(mvTo(m)) === 0 && !after.inCheck()) f.escapes = true;
  if (!after.inCheck()) {
    for (let s = 0; s < 64; s++) {
      if (s === mvFrom(m) || s === mvTo(m)) continue;
      const q = before.sq[s];
      if (q && colorOf(q) === mover && kindOf(q) !== KING && before.hangingValue(s) > 0 && after.sq[s] === q && after.hangingValue(s) === 0) { f.defends = [kindOf(q), s]; break; }
    }
  }
  // pieces left en prise (the bait in a gambit)
  let worst = null;
  for (let s = 0; s < 64; s++) {
    const q = after.sq[s];
    if (q && colorOf(q) === mover && kindOf(q) !== KING) {
      const v = after.hangingValue(s);
      if (v >= 80 && (!worst || v > worst[0])) worst = [v, kindOf(q), s];
    }
  }
  if (worst) {
    let cap = 0, capSee = -1e9;
    for (const c of after.legalCaptures()) if (mvTo(c) === worst[2]) { const g = after.see(c); if (g > capSee) { capSee = g; cap = c; } }
    if (cap) f.hangs = [worst[1], worst[2], cap];
  }
  if (f.kind === PAWN) {
    const ff = fileOf(mvFrom(m));
    let own = 0, heavy = false;
    for (let r = 0; r < 8; r++) {
      const q = after.sq[makeSq(ff, r)];
      if (q === makePiece(mover, PAWN)) own++;
      if (q && colorOf(q) === mover && (kindOf(q) === ROOK || kindOf(q) === QUEEN)) heavy = true;
    }
    if (!own && heavy) f.opensFile = ff;
    for (let s = 0; s < 64; s++) {
      const q = after.sq[s];
      if (q && colorOf(q) === mover && (kindOf(q) === BISHOP || kindOf(q) === QUEEN)) {
        if (after.attacksFrom(s).length - before.attacksFrom(s).length >= 3) { f.frees = kindOf(q); break; }
      }
    }
  }
  return f;
}

const fSquare = (c) => (c === WHITE ? 13 : 53);

function lead(f, seed) {
  const kind = f.kind || PAWN, to = sqName(f.to);
  if (f.mate) return `Checkmate! The ${KIND_NAME[kind]} on ${to} finishes the game.`;
  if (f.castle) {
    return f.castle === 'king'
      ? pick(seed, ['Castles kingside: the king is safe and the rook joins the game.', 'Castles, tucking the king away and connecting the rooks.', 'Castles kingside to get the king out of the center.'])
      : 'Castles queenside: the king steps aside and the rook lands on the d-file at once.';
  }
  if (f.promo) return `Promotes to a ${KIND_NAME[f.promo]}!`;
  if (f.captured) {
    const victim = f.captured;
    if (f.recapture) return `Recaptures on ${to}.`;
    if (f.see <= -150 && kind !== PAWN) return `Sacrifices the ${KIND_NAME[kind]} on ${to}!`;
    if (f.see > 50 && f.see >= VALUE[victim] - 40) return `Wins the ${KIND_NAME[victim]} on ${to}.`;
    if (Math.abs(f.see) <= 40) return victim === kind ? `Trades ${KIND_NAME[kind]}s on ${to}.` : `Gives up the ${KIND_NAME[kind]} for the ${KIND_NAME[victim]} on ${to}.`;
    if (f.see > 50) return `Takes the ${KIND_NAME[victim]} on ${to} and comes out ahead.`;
    return `Takes the ${KIND_NAME[victim]} on ${to}.`;
  }
  if (f.develops) {
    let s = `Develops the ${KIND_NAME[kind]} to ${to}`;
    if (kind === BISHOP && f.mover !== undefined) {
      const target = fSquare(f.mover ^ 1);
      const df = fileOf(target) - fileOf(f.to), dr = rankOf(target) - rankOf(f.to);
      if (Math.abs(df) === Math.abs(dr) && df !== 0) s += `, aiming at ${sqName(target)}`;
    } else if ([18, 21, 42, 45].includes(f.to)) s += ', where it controls the center';
    return s + '.';
  }
  if (f.center && kind === PAWN) return pick(seed, ['Stakes a claim in the center.', 'Grabs space in the center.', 'A central pawn move that fights for the key squares.']);
  if (f.kingWalk) return f.lostCastling ? `The king steps to ${to}, giving up the right to castle.` : `The king steps to ${to}.`;
  if (f.escapes) return `Moves the attacked ${KIND_NAME[kind]} to safety on ${to}.`;
  if (kind === PAWN) return `Pushes the ${FILE_L[fileOf(f.to)]}-pawn to ${to}.`;
  if (kind === QUEEN) return `Brings the queen to ${to}.`;
  if (kind === ROOK) return `Puts the rook on ${to}.`;
  return `${capFirst(KIND_NAME[kind])} to ${to}.`;
}

function extras(f) {
  const out = [];
  if (f.mate) return out;
  if (f.discoveredCheck) out.push('Discovered check!');
  if (f.fork && f.targets.length) {
    const names = f.targets.slice(0, 2).map((t) => pieceOn(t[0], t[1]));
    if (f.check && names.length === 1) out.push(`A fork: it checks the king and hits ${names[0]}.`);
    else if (names.length >= 2) out.push(`A fork! It hits ${names[0]} and ${names[1]}.`);
  } else if (f.pin) out.push(`It pins the ${KIND_NAME[f.pin[0]]} on ${sqName(f.pin[1])} to the ${KIND_NAME[f.pin[2]]}.`);
  else if (f.targets.length) {
    const [k, s, undef] = f.targets[0];
    out.push(undef ? `It attacks ${pieceOn(k, s)}, which is undefended.` : `It attacks ${pieceOn(k, s)}.`);
  }
  if (f.discovered && out.length < 2) out.push(`It also uncovers an attack on ${pieceOn(f.discovered[1], f.discovered[2])}.`);
  if (f.mateThreat) { if (out.length < 2) out.push(`It threatens ${f.mateThreat[0]}, checkmate!`); }
  else if (f.winThreat) {
    const [k, s] = f.winThreat;
    const already = f.targets.some((t) => t[1] === s) || (f.pin && f.pin[1] === s);
    if (!already && out.length < 2) out.push(`Now ${pieceOn(k, s)} is in trouble.`);
  }
  if (out.length < 2 && f.defends) out.push(`It also protects ${pieceOn(f.defends[0], f.defends[1])}.`);
  if (out.length < 2) {
    if (f.opensFile !== undefined) out.push(`The ${FILE_L[f.opensFile]}-file opens up for the rook.`);
    else if (f.frees && !out.length) out.push(`It also opens a line for the ${KIND_NAME[f.frees]}.`);
  }
  return out;
}

/**
 * A note, arrows and a mark for m in `before`. role: {type:'normal'|'offer'|'accept'|'decline'|'mistake'|'punish'|'trapEnd', ...}
 * Arrows use chessground brush names: red (threat), orange (bait), green (idea).
 */
export function describe(before, m, prev, role = { type: 'normal' }) {
  const f = facts(before, m, prev);
  const seed = (before.hlo ^ (mvFrom(m) << 8) ^ mvTo(m)) | 0;
  const mover = f.mover ?? before.stm;
  let arrows = [];
  for (const [, t] of f.targets.slice(0, 2)) arrows.push({ orig: sqName(f.to), dest: sqName(t), brush: 'red' });
  if (f.pin) arrows.push({ orig: sqName(f.to), dest: sqName(f.pin[1]), brush: 'red' });
  if (f.discovered) arrows.push({ orig: sqName(f.discovered[0]), dest: sqName(f.discovered[2]), brush: 'red' });
  if (f.mateThreat) arrows.push({ orig: sqName(mvFrom(f.mateThreat[1])), dest: sqName(mvTo(f.mateThreat[1])), brush: 'red' });
  else if (f.winThreat && !arrows.some((a) => a.dest === sqName(mvTo(f.winThreat[2])))) arrows.push({ orig: sqName(mvFrom(f.winThreat[2])), dest: sqName(mvTo(f.winThreat[2])), brush: 'red' });
  let base = lead(f, seed);
  if (f.check && !f.mate && !f.discoveredCheck && !(f.fork && f.targets.length === 1)) base += ' Check!';
  const ex = extras(f);
  let mark = f.mate ? 'mate' : '';
  let text;
  const join = (b, e) => [b, ...e].join(' ');
  switch (role.type) {
    case 'offer': {
      mark = 'gambit';
      let s = `The gambit! ${base}`;
      if (f.hangs) {
        arrows = arrows.filter((a) => a.brush !== 'red' || a.orig === sqName(f.to));
        arrows.unshift({ orig: sqName(mvFrom(f.hangs[2])), dest: sqName(mvTo(f.hangs[2])), brush: 'orange' });
        s += ` ${COLOR_NAME[mover]} offers ${pieceOn(f.hangs[0], f.hangs[1])} as bait`;
        s += role.idea ? `: if it is taken, ${role.idea}.` : '.';
      } else if (role.idea) s += ` The idea: ${role.idea}.`;
      text = s;
      break;
    }
    case 'accept': {
      mark = 'accept';
      const what = f.captured ? `the ${KIND_NAME[f.captured]}` : 'the material';
      text = `${COLOR_NAME[mover]} accepts the gambit and grabs ${what}.` + (ex[0] ? ' ' + ex[0] : '');
      break;
    }
    case 'decline':
      mark = 'decline';
      text = `${COLOR_NAME[mover]} declines the gambit. ${join(base, ex)}`;
      break;
    case 'mistake': {
      mark = role.blunder ? 'blunder' : 'mistake';
      const why = f.captured ? 'Grabbing material is tempting' : f.check ? 'Giving check looks active' : f.develops || f.castle ? 'It looks like normal development' : f.targets.length ? 'Attacking a piece looks strong' : 'It looks natural';
      const b = base.replace(/\.$/, '');
      const sep = b.endsWith('!') ? ' ' : '. ';
      const crowd = role.crowd ? ` ${role.crowd}` : '';
      text = `${role.blunder ? 'A blunder:' : 'A mistake:'} ${lowerFirst(b)}${sep}${why}, but it runs into ${role.punish}!${crowd}`;
      break;
    }
    case 'punish': {
      if (!mark) mark = 'good';
      let b = base.replace(/\.$/, '');
      if (!b.endsWith('!')) b += '!';
      text = `${b} This punishes the mistake. ${ex.join(' ')}`.trim();
      break;
    }
    case 'trapEnd': {
      if (!mark && (f.captured || f.check)) mark = 'good';
      const s = join(base, ex);
      text = f.mate || !role.result ? s : `${s} ${capFirst(role.result)}`;
      break;
    }
    default: text = join(base, ex);
  }
  return { note: text.trim(), arrows, mark };
}

// ------------------------------------------------------------------ compensation

export function compFacts(b, g) {
  const bd = breakdown(b);
  const gs = bd.sides[g], os = bd.sides[g ^ 1];
  const them = g ^ 1;
  const gDev = gs.developedMinors + (gs.castled ? 1 : 0);
  const oDev = os.developedMinors + (os.castled ? 1 : 0);
  const openFiles = [];
  for (let f = 0; f < 8; f++) {
    let own = false, heavy = false;
    for (let r = 0; r < 8; r++) {
      const q = b.sq[makeSq(f, r)];
      if (q === makePiece(g, PAWN)) own = true;
      if (q && colorOf(q) === g && (kindOf(q) === ROOK || kindOf(q) === QUEEN)) heavy = true;
    }
    if (own) continue;
    const nearKing = Math.abs(fileOf(b.kings[them]) - f) <= 1;
    if (heavy || (nearKing && f >= 3 && f <= 5)) openFiles.push(f);
  }
  const fsq = them === WHITE ? 13 : 53;
  const fPressure = b.sq[fsq] === makePiece(them, PAWN) ? b.attackers(fsq, g).length : 0;
  const cnt = (c) => [27, 28, 35, 36].filter((s) => b.sq[s] === makePiece(c, PAWN)).length;
  const home = [];
  const homes = them === WHITE ? [[KNIGHT, 1], [BISHOP, 2], [BISHOP, 5], [KNIGHT, 6]] : [[KNIGHT, 57], [BISHOP, 58], [BISHOP, 61], [KNIGHT, 62]];
  for (const [k, s] of homes) if (b.sq[s] === makePiece(them, k)) home.push([k, s]);
  const pawnsOn = (c, f) => { let n = 0; for (let r = 0; r < 8; r++) if (b.sq[makeSq(f, r)] === makePiece(c, PAWN)) n++; return n; };
  const doubled = []; for (let f = 0; f < 8; f++) if (pawnsOn(them, f) >= 2) doubled.push(f);
  let isolated = 0;
  for (let f = 0; f < 8; f++) if (pawnsOn(them, f) > 0 && (f === 0 || !pawnsOn(them, f - 1)) && (f === 7 || !pawnsOn(them, f + 1))) isolated++;
  return {
    devLead: gDev - oDev, kingStuck: os.kingInCenter && !os.canCastle, kingCenter: os.kingInCenter && !gs.kingInCenter,
    openFiles, fPressure, center: cnt(g) - cnt(them),
    bishopPair: b.count(g, BISHOP) >= 2 && b.count(them, BISHOP) < 2,
    queenOut: os.queenOut && !gs.queenOut, home, attackers: os.kingAttackers, mobility: gs.mobility - os.mobility, doubled, isolated,
  };
}

/** Plain-English reasons why the gambiteer has compensation at the end of a line. */
export function compensation(b, g) {
  const c = compFacts(b, g);
  const gn = COLOR_NAME[g], on = COLOR_NAME[g ^ 1];
  const out = [];
  if (c.devLead >= 2) {
    const list = c.home.map(([k, s]) => `${KIND_NAME[k]} on ${sqName(s)}`);
    out.push(list.length ? `Development lead: ${on}'s ${joinAnd(list)} still ${list.length === 1 ? 'sits' : 'sit'} at home.` : `Development lead: ${gn} has made ${c.devLead} more useful developing moves than ${on}.`);
  } else if (c.devLead === 1) out.push(`${gn} is a tempo ahead in development.`);
  if (c.kingStuck) out.push(`King safety: ${on}'s king is stuck in the center and can no longer castle.`);
  else if (c.kingCenter) out.push(`King safety: ${on}'s king is still in the center while ${gn}'s is tucked away.`);
  if (c.openFiles.length) {
    const names = c.openFiles.slice(0, 2).map((f) => `${FILE_L[f]}-file`);
    out.push(`Open lines: the ${joinAnd(names)} ${names.length === 1 ? 'is a highway' : 'are highways'} for ${gn}'s rooks and queen.`);
  }
  if (c.fPressure >= 2) out.push(`Pressure on ${g === WHITE ? 'f7' : 'f2'}: ${c.fPressure} ${gn} pieces already aim at the weakest square in ${on}'s camp.`);
  if (c.attackers >= 2 && out.length < 4) out.push(`Attack: ${c.attackers} ${gn} pieces are bearing down on the enemy king.`);
  if (c.center >= 1 && out.length < 4) out.push(`Center: ${gn} owns more of the center, which cramps ${on}'s pieces.`);
  if (c.doubled.length && out.length < 4) out.push(`Structure: ${on}'s pawns are doubled on the ${FILE_L[c.doubled[0]]}-file, a weakness that lasts the whole game.`);
  else if (c.isolated >= 2 && out.length < 4) out.push(`Structure: ${on} has ${c.isolated} isolated pawns to look after.`);
  if (c.queenOut && out.length < 4) out.push(`Tempo: ${on}'s queen came out early and can be chased with gain of time.`);
  if (c.bishopPair && out.length < 4) out.push(`The bishop pair: ${gn}'s two bishops will rake the open board.`);
  if (c.mobility >= 8 && out.length < 4) out.push(`Activity: ${gn}'s pieces have ${c.mobility} more moves available than ${on}'s.`);
  if (!out.length) out.push(`${gn} gets quick, easy development and the initiative for the material.`);
  return out.slice(0, 4);
}

/** One short phrase for an offer note: what accepting gives the gambiteer. */
export function ideaPhrase(bEnd, g, baitFile) {
  const c = compFacts(bEnd, g);
  const gn = COLOR_NAME[g];
  if (c.kingStuck) return `${gn} gets open lines against a king that can't castle`;
  if (c.devLead >= 2) return `${gn} races ahead in development`;
  if (c.attackers >= 2) return `${gn} gets a direct attack on the king`;
  if (baitFile !== undefined && baitFile !== null && c.openFiles.includes(baitFile)) return `${gn} gets the half-open ${FILE_L[baitFile]}-file for the rooks`;
  if (c.fPressure >= 2) return `${gn} piles up on ${g === WHITE ? 'f7' : 'f2'}`;
  if (c.doubled.length) return `${COLOR_NAME[g ^ 1]} is left with doubled ${FILE_L[c.doubled[0]]}-pawns`;
  if (c.devLead >= 1) return `${gn} gains time for development`;
  if (c.openFiles.length) return `${gn} gets the open ${FILE_L[c.openFiles[0]]}-file for the rooks`;
  if (c.center >= 1) return `${gn} takes over the center`;
  return `${gn} gets fast, active piece play`;
}

/** "wins the queen for a bishop", "wins the exchange"... null if `side` did not come out ahead. */
export function swingPhrase(before, after, side) {
  const opp = side ^ 1;
  const cls = (b, c) => [b.count(c, QUEEN), b.count(c, ROOK), b.count(c, BISHOP) + b.count(c, KNIGHT), b.count(c, PAWN)];
  const ob = cls(before, opp), oa = cls(after, opp), gb = cls(before, side), ga = cls(after, side);
  const won = [0, 0, 0, 0], gave = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) { const net = (ob[i] - oa[i]) - (gb[i] - ga[i]); if (net > 0) won[i] = net; else gave[i] = -net; }
  const val = [900, 500, 300, 100];
  const wv = won.reduce((s, n, i) => s + n * val[i], 0), gv = gave.reduce((s, n, i) => s + n * val[i], 0);
  if (wv - gv < 80) return null;
  const names = [['the queen', 'two queens'], ['a rook', 'two rooks'], ['a piece', 'two pieces'], ['a pawn', 'two pawns']];
  const bag = (arr) => { const v = []; arr.forEach((n, i) => { if (n === 1) v.push(names[i][0]); else if (n === 2) v.push(names[i][1]); else if (n > 2) v.push(`${n} ${i === 3 ? 'pawns' : 'pieces'}`); }); return v; };
  if (won.join() === '0,1,0,0' && gave.join() === '0,0,1,0') return 'wins the exchange';
  const w = bag(won), gs = bag(gave);
  const wt = joinAnd(w.slice(0, 2));
  return gs.length ? `wins ${wt} for ${joinAnd(gs.slice(0, 2))}` : `wins ${wt}`;
}

export function gainPhrase(gainCp, mate) {
  if (mate) return 'delivers checkmate';
  if (gainCp >= 800) return 'wins the queen';
  if (gainCp >= 450) return 'wins a rook';
  if (gainCp >= 250) return 'wins a piece';
  if (gainCp >= 120) return 'wins material';
  return 'gets a winning attack';
}

export { joinAnd, capFirst };
