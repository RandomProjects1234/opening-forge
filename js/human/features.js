// Move features for the human move model. The same code runs in the browser
// (to predict what a player of a given rating will play) and in Node (to train
// the weights on real Lichess moves, see tools/train-model.mjs).
import {
  WHITE, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, VALUE, colorOf, kindOf, mvFrom, mvTo, mvPromo, isCapture, isCastle, parseSq,
  CASTLE_WK, CASTLE_WQ, CASTLE_BK, CASTLE_BQ,
} from '../core/board.js';
import { Glance } from '../core/glance.js';

export const FEATURES = [
  'looks', 'looksBest', 'looksOk', 'capture', 'capVal', 'see', 'takesLastMoved', 'check', 'mate', 'castle',
  'develop', 'centerPawn', 'pawn', 'doublePush', 'flankPawn', 'queen', 'king', 'rook', 'knight', 'bishop',
  'retreat', 'escape', 'leavesHanging', 'newThreat', 'distance', 'promo', 'evenTrade', 'intoPawnAttack', 'earlyQueen', 'edgeKnight',
  'losesCastling', 'freePiece', 'pawnKicks', 'inCheck', 'openingDevelop', 'openingCastle', 'openingFlank', 'bias',
];
export const NF = FEATURES.length;

const glance = new Glance();
const rel = (s, c) => (c === WHITE ? s >> 3 : 7 - (s >> 3));

/** Mover's pieces that the opponent can win (value >= 100), as a Map square -> value. */
function hangingMap(b, mover) {
  const out = new Map();
  for (let s = 0; s < 64; s++) {
    const p = b.sq[s];
    if (!p || colorOf(p) !== mover || kindOf(p) === KING) continue;
    if (!b.attacked(s, mover ^ 1)) continue;
    const v = b.hangingValue(s);
    if (v >= 100) out.set(s, v);
  }
  return out;
}

/**
 * Feature rows for every legal move. Returns {moves, rows: Float32Array[]}.
 * `prev` is the opponent's last move as uci ('' if unknown). `scored` may pass
 * precomputed glance scores [{move, score}] to save time.
 */
export function moveFeatures(board, prev = '', scored = null) {
  const b = board.clone();
  const mover = b.stm, them = mover ^ 1;
  const list = scored || glance.scoreMoves(b, 1, { maxNodes: 4000 });
  const moves = list.map((x) => x.move);
  if (!moves.length) return { moves, rows: [] };
  const best = list[0].score;
  const prevDest = prev && prev.length >= 4 ? parseSq(prev.slice(2, 4)) : -1;
  const opening = b.fullmove <= 10;
  const inCheck = b.inCheck();
  const before = hangingMap(b, mover);
  const rows = [];
  for (const { move: m, score } of list) {
    const f = new Float32Array(NF);
    const from = mvFrom(m), to = mvTo(m), p = b.sq[from], k = kindOf(p);
    const victim = b.sq[to] ? kindOf(b.sq[to]) : (isCapture(m) ? PAWN : 0);
    const d = Math.max(-6, Math.min(0, (score - best) / 100));
    f[0] = d;
    f[1] = d >= -0.2 ? 1 : 0;
    f[2] = d < -0.2 && d >= -1 ? 1 : 0;
    f[3] = isCapture(m) ? 1 : 0;
    f[4] = victim ? VALUE[victim] / 100 : 0;
    const see = isCapture(m) ? b.see(m) : 0;
    f[5] = Math.max(-9, Math.min(9, see / 100));
    f[6] = isCapture(m) && to === prevDest ? 1 : 0;
    b.make(m);
    const check = b.inCheck();
    f[7] = check ? 1 : 0;
    f[8] = check && !b.hasLegalMove() ? 1 : 0;
    f[9] = isCastle(m) ? 1 : 0;
    f[10] = (k === KNIGHT || k === BISHOP) && rel(from, mover) === 0 ? 1 : 0;
    const tf = to & 7;
    f[11] = k === PAWN && (tf === 3 || tf === 4) && rel(to, mover) >= 2 && rel(to, mover) <= 4 ? 1 : 0;
    f[12] = k === PAWN ? 1 : 0;
    f[13] = k === PAWN && Math.abs(to - from) === 16 ? 1 : 0;
    f[14] = k === PAWN && (tf <= 1 || tf >= 6) ? 1 : 0;
    f[15] = k === QUEEN ? 1 : 0;
    f[16] = k === KING && !isCastle(m) ? 1 : 0;
    f[17] = k === ROOK ? 1 : 0;
    f[18] = k === KNIGHT ? 1 : 0;
    f[19] = k === BISHOP ? 1 : 0;
    f[20] = k !== PAWN && k !== KING && rel(to, mover) < rel(from, mover) ? 1 : 0;
    f[21] = before.has(from) && !b.attacked(to, them) ? 1 : 0;
    // new hanging pieces after the move (the side to move is now the opponent)
    let worst = 0;
    for (let s = 0; s < 64; s++) {
      const q = b.sq[s];
      if (!q || colorOf(q) !== mover || kindOf(q) === KING) continue;
      if (!b.attacked(s, them)) continue;
      const v = b.hangingValue(s);
      if (v >= 100 && v > (before.get(s) || 0) + 50 && v > worst) worst = v;
    }
    f[22] = Math.min(9, worst / 100);
    // new attacks on enemy pieces worth more than the mover, or undefended
    let threat = 0;
    if (k !== KING) {
      for (const t of b.attacksFrom(to)) {
        const q = b.sq[t];
        if (!q || colorOf(q) !== them || kindOf(q) === KING) continue;
        if (VALUE[kindOf(q)] > VALUE[k] || !b.attacked(t, them)) threat = Math.max(threat, VALUE[kindOf(q)] / 100);
      }
    }
    f[23] = threat;
    f[24] = Math.max(Math.abs((to & 7) - (from & 7)), Math.abs((to >> 3) - (from >> 3))) / 7;
    f[25] = mvPromo(m) ? 1 : 0;
    f[26] = isCapture(m) && Math.abs(see) <= 40 && victim === k ? 1 : 0;
    // destination attacked by an enemy pawn
    const fwd = mover === WHITE ? 8 : -8;
    const ep1 = to + fwd - 1, ep2 = to + fwd + 1, ep = them * 8 + PAWN;
    f[27] = k !== PAWN && (((to & 7) > 0 && ep1 >= 0 && ep1 < 64 && b.sq[ep1] === ep) || ((to & 7) < 7 && ep2 >= 0 && ep2 < 64 && b.sq[ep2] === ep)) ? 1 : 0;
    f[28] = k === QUEEN && b.fullmove <= 8 ? 1 : 0;
    f[29] = k === KNIGHT && (tf === 0 || tf === 7) ? 1 : 0;
    const rights = mover === WHITE ? CASTLE_WK | CASTLE_WQ : CASTLE_BK | CASTLE_BQ;
    const castAfter = b.castling;
    b.unmake();
    f[30] = !isCastle(m) && (b.castling & rights) && !(castAfter & rights) ? 1 : 0;
    f[31] = isCapture(m) && victim && see >= VALUE[victim] - 50 ? 1 : 0;
    f[32] = k === PAWN && threat >= 3 ? 1 : 0;
    f[33] = inCheck ? 1 : 0;
    f[34] = opening ? f[10] : 0;
    f[35] = opening ? f[9] : 0;
    f[36] = opening ? f[14] : 0;
    f[37] = 1;
    rows.push(f);
  }
  return { moves, rows };
}

/** Softmax probabilities for rows under weights w (Float32Array NF). */
export function softmax(rows, w, temp = 1) {
  const z = rows.map((f) => { let s = 0; for (let i = 0; i < NF; i++) s += f[i] * w[i]; return s / temp; });
  const mx = Math.max(...z);
  const e = z.map((v) => Math.exp(v - mx));
  const sum = e.reduce((a, c) => a + c, 0);
  return e.map((v) => v / sum);
}
