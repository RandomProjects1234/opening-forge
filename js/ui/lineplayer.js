// A board that steps through a line with notes: used by the Trap Lab, the
// Library previews and the Gambit Forge.
import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { BoardView } from './board.js';
import { sound } from './sound.js';
import { fmtSan } from '../editor/movelist.js';

/**
 * opts: {start: Board, moves: [uci], notes: {ply: text}, arrows: {ply: shapes}, orientation, marks: {ply: cls}, onPly(i)}
 */
export function createLinePlayer(opts = {}) {
  const view = new BoardView({ orientation: opts.orientation || 'white', movable: false, viewOnly: false });
  const note = h('div.lp-note');
  const counter = h('span.small.dim');
  const strip = h('div.lp-strip');
  let start = null, moves = [], notes = {}, arrows = {}, marks = {}, boards = [], i = 0, timer = null;
  const playBtn = h('button.icon-btn', { title: 'Play', onclick: () => toggle() }, icon('play'));
  const el = h('div.line-player',
    view.el,
    h('div.board-tools', h('button.icon-btn', { onclick: () => go(0) }, icon('first')), h('button.icon-btn', { onclick: () => go(i - 1) }, icon('prev')), playBtn,
      h('button.icon-btn', { onclick: () => go(i + 1) }, icon('next')), h('button.icon-btn', { onclick: () => go(moves.length) }, icon('last')), h('div.spacer'), counter,
      h('button.icon-btn', { title: 'Flip', onclick: () => view.flip() }, icon('flip'))),
    strip, note);

  function load(o) {
    stop();
    start = o.start.clone();
    moves = o.moves || [];
    notes = o.notes || {};
    arrows = o.arrows || {};
    marks = o.marks || {};
    if (o.orientation) view.setOrientation(o.orientation);
    boards = [start.clone()];
    const b = start.clone();
    const sans = [];
    for (const u of moves) { const m = b.parseUci(u); if (!m) break; sans.push(b.san(m)); b.make(m); boards.push(b.clone()); }
    moves = moves.slice(0, boards.length - 1);
    clear(strip);
    let ply = (start.fullmove - 1) * 2 + (start.stm === 0 ? 0 : 1);
    sans.forEach((s, k) => {
      const p = ply + k;
      const num = p % 2 === 0 ? `${p / 2 + 1}.` : k === 0 || (o.numberAt || []).includes(k) ? `${(p - 1) / 2 + 1}…` : '';
      strip.append(h('span.lp-mv' + (marks[k + 1] ? '.' + marks[k + 1] : ''), { dataset: { k: k + 1 }, onclick: () => go(k + 1) }, num + fmtSan(s)));
    });
    go(o.at ?? 0, true);
  }

  function go(k, silent = false) {
    k = Math.max(0, Math.min(moves.length, k));
    const forward = k === i + 1;
    i = k;
    const b = boards[k];
    view.setPosition(b, k > 0 ? moves[k - 1] : null, { shapes: arrows[k] || [] });
    view.setBadge(k > 0 ? moves[k - 1].slice(2, 4) : null, marks[k] && ['brilliant', 'blunder', 'mistake', 'great', 'trap'].includes(marks[k]) ? marks[k] : null);
    if (forward && !silent) { const m = boards[k - 1].parseUci(moves[k - 1]); if (m) sound.forMove(boards[k - 1], m); }
    counter.textContent = `${k} / ${moves.length}`;
    for (const s of strip.children) s.classList.toggle('on', +s.dataset.k === k);
    clear(note);
    if (notes[k]) note.append(notes[k]);
    opts.onPly?.(k);
  }

  function toggle() { if (timer) stop(); else { if (i >= moves.length) go(0); playBtn.replaceChildren(icon('pause')); timer = setInterval(() => { if (i >= moves.length) stop(); else go(i + 1); }, 900); } }
  function stop() { clearInterval(timer); timer = null; playBtn.replaceChildren(icon('play')); }

  return { el, load, go, view, stop, get ply() { return i; }, destroy() { stop(); view.destroy(); } };
}
