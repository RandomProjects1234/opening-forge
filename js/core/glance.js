// "Glance": a small, fast alpha-beta engine in plain JS. It is deliberately
// shallow. It models what a club player sees at a glance (a couple of plies
// plus the obvious captures), it builds natural-looking move orders, and it
// gives the teaching notes their position facts. Stockfish does the real
// judging. The evaluation is ported from Gambiteer's engine/eval.rs.
import {
  Board, WHITE, BLACK, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, KING_ATT, CASTLE_WK, CASTLE_WQ, CASTLE_BK, CASTLE_BQ,
  colorOf, kindOf, makePiece, mvFrom, mvTo, mvPromo, isCapture, SEE_VALUE, fileOf, rankOf, makeSq,
} from './board.js';

const MG_VAL = [0, 100, 320, 335, 490, 960, 0];
const EG_VAL = [0, 115, 300, 320, 520, 950, 0];
const PHASE_W = [0, 0, 1, 1, 2, 4, 0];
// tables as seen from White with rank 8 on top
const PAWN_MG = [0, 0, 0, 0, 0, 0, 0, 0, 60, 70, 70, 80, 80, 70, 70, 60, 20, 25, 30, 40, 40, 30, 25, 20, 5, 10, 15, 30, 30, 15, 10, 5, 0, 0, 10, 25, 25, 10, 0, 0, 5, 0, 0, 10, 10, -5, 0, 5, 5, 10, 10, -25, -25, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0];
const PAWN_EG = [0, 0, 0, 0, 0, 0, 0, 0, 90, 90, 90, 90, 90, 90, 90, 90, 50, 50, 50, 50, 50, 50, 50, 50, 30, 30, 30, 30, 30, 30, 30, 30, 15, 15, 15, 15, 15, 15, 15, 15, 5, 5, 5, 5, 5, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const KNIGHT_T = [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 5, 5, 0, -20, -40, -30, 5, 15, 20, 20, 15, 5, -30, -30, 5, 20, 25, 25, 20, 5, -30, -30, 0, 15, 25, 25, 15, 0, -30, -30, 5, 15, 15, 15, 15, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -35, -30, -30, -30, -30, -35, -50];
const BISHOP_T = [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 15, 0, 0, 0, 0, 15, -10, -20, -10, -15, -10, -10, -15, -10, -20];
const ROOK_T = [0, 0, 0, 5, 5, 0, 0, 0, 10, 15, 15, 15, 15, 15, 15, 10, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 10, 10, 5, 0, -5];
const QUEEN_T = [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, -5, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, 0, -5, -10, -10, -20];
const KING_MG = [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -25, -25, -20, -20, -10, 15, 15, -5, -10, -10, -5, 20, 15, 20, 35, 15, -10, 0, 10, 40, 25];
const KING_EG = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
const PASSED_EG = [0, 10, 15, 25, 45, 75, 120, 0];
const PASSED_MG = [0, 5, 8, 12, 20, 35, 60, 0];
const TABLES = [null, [PAWN_MG, PAWN_EG], [KNIGHT_T, KNIGHT_T], [BISHOP_T, BISHOP_T], [ROOK_T, ROOK_T], [QUEEN_T, QUEEN_T], [KING_MG, KING_EG]];
const pstIdx = (c, s) => (c === WHITE ? (7 - (s >> 3)) * 8 + (s & 7) : (s >> 3) * 8 + (s & 7));

/** Evaluation from White's point of view; with `facts` it also fills a breakdown. */
export function evaluateWhite(b, facts) {
  if (b.insufficientMaterial()) return 0;
  const sq = b.sq;
  const mg = [0, 0], eg = [0, 0];
  let phase = 0;
  const pawnFiles = [new Int8Array(8), new Int8Array(8)];
  const pawnSq = [[], []];
  const bishops = [0, 0], queens = [0, 0];
  for (let s = 0; s < 64; s++) {
    const p = sq[s];
    if (!p) continue;
    const c = colorOf(p), k = kindOf(p);
    if (k === PAWN) { pawnFiles[c][s & 7]++; pawnSq[c].push(s); }
    if (k === QUEEN) queens[c]++;
  }
  const zone = [new Set([...KING_ATT[b.kings[0]], b.kings[0]]), new Set([...KING_ATT[b.kings[1]], b.kings[1]])];
  const attUnits = [0, 0], attCount = [0, 0], mobility = [0, 0], undeveloped = [0, 0], developed = [0, 0];
  for (let s = 0; s < 64; s++) {
    const p = sq[s];
    if (!p) continue;
    const c = colorOf(p), k = kindOf(p), pi = pstIdx(c, s);
    const [tm, te] = TABLES[k];
    mg[c] += MG_VAL[k] + tm[pi];
    eg[c] += EG_VAL[k] + te[pi];
    phase += PHASE_W[k];
    const enemy = c ^ 1;
    const relRank = c === WHITE ? s >> 3 : 7 - (s >> 3);
    const f = s & 7;
    if (k === PAWN) {
      let passed = true;
      for (const t of pawnSq[enemy]) {
        if (Math.abs((t & 7) - f) <= 1 && (c === WHITE ? (t >> 3) > (s >> 3) : (t >> 3) < (s >> 3))) { passed = false; break; }
      }
      if (passed) { mg[c] += PASSED_MG[relRank]; eg[c] += PASSED_EG[relRank]; }
      const left = f > 0 && pawnFiles[c][f - 1] > 0, right = f < 7 && pawnFiles[c][f + 1] > 0;
      if (!left && !right) { mg[c] -= 10; eg[c] -= 18; }
    } else if (k !== KING) {
      const att = b.attacksFrom(s);
      let mob = 0, inZone = 0;
      for (const t of att) {
        const q = sq[t];
        if (!q || colorOf(q) !== c) mob++;
        if (zone[enemy].has(t)) inZone++;
      }
      mobility[c] += mob;
      const [wm, we, center] = k === KNIGHT ? [4, 4, 4] : k === BISHOP ? [5, 5, 6] : k === ROOK ? [2, 4, 7] : [1, 2, 12];
      mg[c] += wm * (mob - center);
      eg[c] += we * (mob - center);
      if (inZone) { attCount[c]++; attUnits[c] += (k === KNIGHT || k === BISHOP ? 2 : k === ROOK ? 3 : 5) * inZone; }
      if (k === BISHOP) bishops[c]++;
      if (k === ROOK && pawnFiles[c][f] === 0) {
        if (pawnFiles[enemy][f] === 0) { mg[c] += 25; eg[c] += 15; } else { mg[c] += 12; eg[c] += 8; }
      }
      if (k === KNIGHT || k === BISHOP) { if (relRank === 0) undeveloped[c]++; else developed[c]++; }
    }
  }
  for (let c = 0; c < 2; c++) {
    for (let f = 0; f < 8; f++) if (pawnFiles[c][f] > 1) { const extra = pawnFiles[c][f] - 1; mg[c] -= 12 * extra; eg[c] -= 20 * extra; }
    if (bishops[c] >= 2) { mg[c] += 30; eg[c] += 50; }
  }
  const ks = [null, null];
  for (let c = 0; c < 2; c++) {
    const enemy = c ^ 1, k = b.kings[c], kf = k & 7;
    const relRank = c === WHITE ? k >> 3 : 7 - (k >> 3);
    let penalty = 0, openNear = 0, shieldMissing = 0;
    if (queens[enemy] > 0) {
      for (let ff = Math.max(0, kf - 1); ff <= Math.min(7, kf + 1); ff++) {
        if (pawnFiles[c][ff] === 0) { openNear++; penalty += 15; if (pawnFiles[enemy][ff] === 0) penalty += 10; }
      }
      if (relRank <= 1 && kf !== 3 && kf !== 4) {
        const dir = c === WHITE ? 8 : -8;
        const pawn = makePiece(c, PAWN);
        for (let ff = Math.max(0, kf - 1); ff <= Math.min(7, kf + 1); ff++) {
          const base = makeSq(ff, (k + dir) >> 3);
          const s2 = base + dir;
          if (sq[base] !== pawn && (s2 < 0 || s2 >= 64 || sq[s2] !== pawn)) { shieldMissing++; penalty += 14; }
        }
      }
    }
    const rights = c === WHITE ? b.castling & (CASTLE_WK | CASTLE_WQ) : b.castling & (CASTLE_BK | CASTLE_BQ);
    const inCenter = kf >= 2 && kf <= 5 && relRank <= 1;
    if (inCenter && queens[enemy] > 0) penalty += rights === 0 ? 35 : 8;
    if (attCount[enemy] >= 2 && queens[enemy] > 0) { const u = Math.min(attUnits[enemy], 40); penalty += Math.min((u * u) >> 2, 400); }
    penalty += undeveloped[c] * 8;
    const qhome = c === WHITE ? 3 : 59;
    const queenOut = queens[c] > 0 && sq[qhome] !== makePiece(c, QUEEN);
    if (queenOut && undeveloped[c] >= 3) penalty += 15;
    mg[c] -= penalty;
    const castled = !inCenter && relRank <= 1 && (kf <= 2 || kf >= 6);
    ks[c] = { openNear, shieldMissing, castled, rights: rights !== 0, queenOut };
  }
  mg[b.stm] += 12; // tempo
  phase = Math.min(phase, 24);
  const score = Math.trunc(((mg[0] - mg[1]) * phase + (eg[0] - eg[1]) * (24 - phase)) / 24);
  if (facts) {
    facts.phase = phase;
    facts.score = score;
    facts.sides = [0, 1].map((c) => {
      const k = b.kings[c], relRank = c === WHITE ? k >> 3 : 7 - (k >> 3);
      const back = c === WHITE ? 0 : 7;
      const rooks = []; for (let f = 0; f < 8; f++) if (sq[makeSq(f, back)] === makePiece(c, ROOK)) rooks.push(f);
      let connected = rooks.length === 2;
      if (connected) for (let f = rooks[0] + 1; f < rooks[1]; f++) if (sq[makeSq(f, back)]) connected = false;
      return {
        material: b.material(c), developedMinors: developed[c], undevelopedMinors: undeveloped[c],
        castled: ks[c].castled, canCastle: ks[c].rights,
        kingInCenter: (k & 7) >= 2 && (k & 7) <= 5 && relRank <= 1 && !ks[c].castled,
        mobility: mobility[c],
        centerPawns: [27, 28, 35, 36].filter((s) => sq[s] === makePiece(c, PAWN)).length,
        openFilesNearKing: ks[c].openNear, kingAttackers: attCount[c ^ 1], shieldMissing: ks[c].shieldMissing,
        queenOut: ks[c].queenOut, rooksConnected: connected,
      };
    });
  }
  return score;
}

export function evaluate(b) { const s = evaluateWhite(b); return b.stm === WHITE ? s : -s; }
export function breakdown(b) { const f = {}; evaluateWhite(b, f); return f; }

// ------------------------------------------------------------------ search

const MATE = 30000;
const INF = 32000;

export class Glance {
  constructor() {
    this.tt = new Map();
    this.nodes = 0;
    this.maxNodes = Infinity;
    this.stopped = false;
    this.killers = [];
  }

  /** Quick search: {score (side-to-move view), best, pv}. depth in plies (1-4 is typical). */
  search(board, depth, opts = {}) {
    const b = board.clone();
    this.nodes = 0; this.stopped = false;
    this.maxNodes = opts.maxNodes || 200000;
    this.killers = [];
    if (this.tt.size > 400000) this.tt.clear();
    let best = 0, score = 0, pv = [];
    for (let d = 1; d <= depth; d++) {
      const line = [];
      const s = this.alphabeta(b, d, -INF, INF, 0, line);
      if (this.stopped && d > 1) break;
      score = s; pv = line; best = line[0] || 0;
    }
    return { score, best, pv, nodes: this.nodes };
  }

  /** Score every legal move with a shallow search (mover's view, higher = better for the mover). */
  scoreMoves(board, depth = 1, opts = {}) {
    const b = board.clone();
    const out = [];
    for (const m of b.legalMoves()) {
      b.make(m);
      this.nodes = 0; this.stopped = false; this.maxNodes = opts.maxNodes || 20000;
      const line = [];
      const s = depth > 0 ? -this.alphabeta(b, depth - 1 < 0 ? 0 : depth - 1, -INF, INF, 1, line) : -this.qsearch(b, -INF, INF, 0);
      b.unmake();
      out.push({ move: m, score: s, reply: line[0] || 0 });
    }
    out.sort((a, c) => c.score - a.score);
    return out;
  }

  order(b, moves, ttMove, ply) {
    const k = this.killers[ply];
    const sc = moves.map((m) => {
      if (m === ttMove) return 1e6;
      if (isCapture(m)) {
        const victim = b.sq[mvTo(m)] ? kindOf(b.sq[mvTo(m)]) : PAWN;
        return 1e5 + SEE_VALUE[victim] * 10 - kindOf(b.sq[mvFrom(m)]);
      }
      if (mvPromo(m)) return 9e4;
      if (k && (m === k[0] || m === k[1])) return 8e4;
      return 0;
    });
    const idx = moves.map((_, i) => i).sort((a, c) => sc[c] - sc[a]);
    return idx.map((i) => moves[i]);
  }

  alphabeta(b, depth, alpha, beta, ply, pvOut) {
    if (++this.nodes > this.maxNodes) { this.stopped = true; return 0; }
    if (depth <= 0) return this.qsearch(b, alpha, beta, ply);
    const key = b.key();
    const tte = this.tt.get(key);
    if (tte && tte.depth >= depth && ply > 0) {
      if (tte.flag === 0) return tte.score;
      if (tte.flag === 1 && tte.score >= beta) return tte.score;
      if (tte.flag === 2 && tte.score <= alpha) return tte.score;
    }
    const inCheck = b.inCheck();
    if (inCheck) depth++;
    const moves = this.order(b, b.pseudoMoves([]), tte ? tte.move : 0, ply);
    let legal = 0, bestScore = -INF, bestMove = 0;
    const a0 = alpha;
    for (const m of moves) {
      b.make(m);
      if (b.attacked(b.kings[b.stm ^ 1], b.stm)) { b.unmake(); continue; }
      legal++;
      const line = [];
      const s = -this.alphabeta(b, depth - 1, -beta, -alpha, ply + 1, line);
      b.unmake();
      if (this.stopped) return 0;
      if (s > bestScore) {
        bestScore = s; bestMove = m;
        if (s > alpha) {
          alpha = s;
          pvOut.length = 0; pvOut.push(m, ...line);
          if (s >= beta) {
            if (!isCapture(m)) { const k = this.killers[ply] || (this.killers[ply] = [0, 0]); if (k[0] !== m) { k[1] = k[0]; k[0] = m; } }
            break;
          }
        }
      }
    }
    if (!legal) return inCheck ? -MATE + ply : 0;
    if (b.halfmove >= 100) return 0;
    this.tt.set(key, { depth, score: bestScore, flag: bestScore >= beta ? 1 : bestScore <= a0 ? 2 : 0, move: bestMove });
    return bestScore;
  }

  qsearch(b, alpha, beta, ply) {
    if (++this.nodes > this.maxNodes) { this.stopped = true; return 0; }
    const inCheck = b.inCheck();
    let stand = -INF;
    if (!inCheck) {
      stand = evaluate(b);
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      if (ply > 24) return stand;
    }
    const moves = inCheck ? b.pseudoMoves([]) : b.pseudoMoves([], true);
    const ordered = this.order(b, moves, 0, ply);
    let best = stand, legal = 0;
    for (const m of ordered) {
      if (!inCheck && isCapture(m) && b.see(m) < 0) continue;
      b.make(m);
      if (b.attacked(b.kings[b.stm ^ 1], b.stm)) { b.unmake(); continue; }
      legal++;
      const s = -this.qsearch(b, -beta, -alpha, ply + 1);
      b.unmake();
      if (this.stopped) return 0;
      if (s > best) { best = s; if (s > alpha) { alpha = s; if (s >= beta) break; } }
    }
    if (inCheck && !legal) return -MATE + ply;
    return best;
  }
}

export const glance = new Glance();
export const isMateScore = (s) => Math.abs(s) > MATE - 500;

/** Material for `side` once pending captures are resolved (Gambiteer's settled_material). */
export function settledMaterial(board, side) {
  const b = board.clone();
  if (b.isCheckmate()) return b.stm === side ? -10000 : 10000;
  const q = (alpha, beta, depth) => {
    const stand = b.materialBalance(b.stm);
    if (depth > 8 || stand >= beta) return stand;
    alpha = Math.max(alpha, stand);
    const caps = b.legalCaptures().sort((x, y) => (b.sq[mvTo(y)] ? SEE_VALUE[kindOf(b.sq[mvTo(y)])] : 100) - (b.sq[mvTo(x)] ? SEE_VALUE[kindOf(b.sq[mvTo(x)])] : 100));
    for (const c of caps) {
      if (b.see(c) < 0) continue;
      b.make(c);
      const s = -q(-beta, -alpha, depth + 1);
      b.unmake();
      if (s >= beta) return s;
      alpha = Math.max(alpha, s);
    }
    return alpha;
  };
  const s = q(-100000, 100000, 0);
  return b.stm === side ? s : -s;
}
