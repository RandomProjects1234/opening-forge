// Move grading in the chess.com / Lichess spirit, from win-probability loss.
// "Brilliant" has to be earned (the rule from the Tom Pearly videos): the
// engine's top move, a real sacrifice of at least a minor piece, clearly better
// than the alternatives, and not already a trivially won position.
import { winProb } from '../engine/stockfish.js';
import { WHITE, SEE_VALUE, kindOf, mvTo, isEp, isCastle } from '../core/board.js';

export const GRADE_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'sacrifice', 'inaccuracy', 'miss', 'mistake', 'blunder'];
export const GOOD_GRADES = new Set(['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced']);
export const BAD_GRADES = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

/**
 * Material the mover offers with move m (centipawns, >0 = sacrifice): the best
 * static exchange the opponent has after the move, minus what the move itself
 * captured. A piece left "en prise" counts even when taking it loses to a
 * tactic: that is exactly what makes a sacrifice brilliant.
 */
export function sacrificeSize(before, m) {
  const after = before.made(m);
  let captured = 0;
  if (isEp(m)) captured = SEE_VALUE[1];
  else if (before.sq[mvTo(m)] && !isCastle(m)) captured = SEE_VALUE[kindOf(before.sq[mvTo(m)])];
  let worst = 0;
  for (const c of after.legalCaptures()) {
    const g = after.see(c);
    if (g > worst) worst = g;
  }
  return Math.max(0, worst - captured);
}

/**
 * Grade one move. All scores are centipawns from WHITE's view.
 *  before: Board, m: move, bestCp: eval of best move (position before), bestUci,
 *  playedCp: eval after the move, secondCp: second-best line (or null), book: in opening theory
 *  opts: {brilliant: 'strict'|'normal'|'off'}
 * Returns {cls, loss, winBefore, winAfter, sac}
 */
export function gradeMove({ before, m, uciPlayed, bestCp, bestUci, playedCp, secondCp = null, book = false, onlyMove = false }, opts = {}) {
  const sign = before.stm === WHITE ? 1 : -1;
  const best = winProb(sign * bestCp);
  const played = winProb(sign * playedCp);
  const second = secondCp === null || secondCp === undefined ? null : winProb(sign * secondCp);
  const loss = Math.max(0, best - played);
  const isBest = uciPlayed === bestUci || loss < 0.004;
  const mode = opts.brilliant || 'strict';
  const res = { cls: 'good', loss, winBefore: best, winAfter: played, sac: 0 };
  if (onlyMove) { res.cls = 'forced'; return res; }

  let sac = 0;
  if (mode !== 'off' && (isBest || loss < 0.02)) { sac = sacrificeSize(before, m); res.sac = sac; }
  const minSac = mode === 'strict' ? 200 : 100;
  const gap = second === null ? null : best - second;

  if (mode !== 'off' && isBest && sac >= minSac && played >= 0.5 && best < (mode === 'strict' ? 0.9 : 0.97) && (gap === null ? mode !== 'strict' || sac >= 300 : gap >= (mode === 'strict' ? 0.07 : 0.03))) {
    res.cls = 'brilliant';
    return res;
  }
  if (isBest && gap !== null && gap >= 0.15 && best < 0.95 && played >= 0.35) { res.cls = 'great'; return res; }
  if (book && loss <= 0.1) { res.cls = 'book'; return res; }
  if (isBest) { res.cls = 'best'; return res; }
  if (sac >= minSac && loss <= 0.1 && played >= 0.4) { res.cls = 'sacrifice'; return res; }
  if (loss <= 0.02) res.cls = 'excellent';
  else if (loss <= 0.05) res.cls = 'good';
  else if (loss <= 0.1) res.cls = 'inaccuracy';
  else if (best >= 0.7 && played >= 0.35 && loss <= 0.3) res.cls = 'miss';
  else if (loss <= 0.2) res.cls = 'mistake';
  else res.cls = 'blunder';
  return res;
}

/** Accuracy (chess.com-style curve) from a win-probability loss in percent points. */
export function accuracyOf(lossPct) {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * lossPct) - 3.1669));
}
