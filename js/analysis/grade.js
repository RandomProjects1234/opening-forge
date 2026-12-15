// Grade the moves of an opening with Stockfish (batch, through the engine pool).
import { enginePool } from '../engine/engines.js';
import { scoreCp } from '../engine/stockfish.js';
import { gradeMove } from './classify.js';
import { isBook } from '../rep/openings.js';
import { settings } from '../settings.js';
import { WHITE } from '../core/board.js';
import { human } from '../human/human.js';

/** Is move `m` from `before` established theory (named line, or common in real games)? */
export function isTheory(before, m, after) {
  if (isBook(after)) return true;
  if (settings.bookFromTree && human.tree) {
    const e = human.tree.get(before.key());
    if (e) {
      const x = e.moves.find((mm) => mm.m === (m & 0x7fff));
      if (x && x.c.reduce((a, c) => a + c, 0) >= 400) return true;
    }
  }
  return false;
}

/** Grade node `id` from its parent's eval and its own. Needs both evals. */
export function gradeNode(op, id) {
  const n = op.node(id);
  if (!n || !n.parent) return null;
  const p = op.node(n.parent);
  if (!p.eval || !n.eval) return null;
  const before = op.boardAt(n.parent);
  const m = op.moveOf(id);
  if (!m) return null;
  const after = op.boardAt(id);
  const res = gradeMove({
    before, m, uciPlayed: n.uci, bestCp: p.eval.cp, bestUci: p.eval.best, playedCp: n.eval.cp, secondCp: p.eval.second,
    book: isTheory(before, m, after), onlyMove: before.legalMoves().length === 1,
  }, { brilliant: settings.brilliant });
  n.grade = { loss: Math.round(res.loss * 1000) / 1000, sac: res.sac };
  if (!n.clsLocked) n.cls = settings.classify ? res.cls : null;
  return res;
}

/** Evaluate positions (MultiPV 2) for the given node ids; skips ones already done at this depth. */
export async function evaluateNodes(op, ids, { depth = settings.batchDepth || 14, onProgress, stale } = {}) {
  const pool = enginePool();
  let done = 0;
  const todo = ids.filter((id) => { const n = op.node(id); return n && !(n.eval && n.eval.d >= depth); });
  onProgress?.(0, todo.length);
  await Promise.all(todo.map(async (id) => {
    const b = op.boardAt(id);
    const n = op.node(id);
    if (!b.hasLegalMove()) {
      n.eval = { cp: b.inCheck() ? (b.stm === WHITE ? -10000 : 10000) : 0, d: 99, best: null, second: null };
    } else {
      try {
        const res = await pool.analyse({ fen: b.fen(), depth, multipv: 2, stale });
        const node = op.node(id);
        if (node && res.lines.length) {
          const sgn = b.stm === WHITE ? 1 : -1;
          const top = res.lines[0], sec = res.lines[1];
          node.eval = { cp: sgn * scoreCp(top), d: res.depth, best: top.pv[0] || null, second: sec ? sgn * scoreCp(sec) : null };
        }
      } catch (e) { if (!e.cancelled) console.warn(e); else if (stale?.()) return; }
    }
    done++;
    onProgress?.(done, todo.length);
  }));
}

/** Evaluate and grade every move of an opening (or a subset of node ids). Returns counts per grade. */
export async function gradeOpening(op, opts = {}) {
  const ids = opts.ids || (() => { const a = []; op.walk((n) => { a.push(n.id); }); return a; })();
  const withParents = new Set(ids);
  for (const id of ids) { const n = op.node(id); if (n?.parent) withParents.add(n.parent); }
  await evaluateNodes(op, [...withParents], opts);
  if (opts.stale?.()) return null;
  const counts = {};
  for (const id of ids) {
    if (id === 'r') continue;
    const r = gradeNode(op, id);
    if (r) { const c = op.node(id).cls; if (c) counts[c] = (counts[c] || 0) + 1; }
  }
  return counts;
}
