// Move list with variations, comments, NAGs, badges and tags. Two layouts:
// "columns" (chess.com-like main line table with variation blocks) and
// "inline" (one flowing PGN-style text).
import { h, clear } from '../ui/dom.js';
import { badgeEl } from '../ui/board.js';
import { NAG_SYMBOL } from '../rep/repertoire.js';
import { settings } from '../settings.js';

const FIG = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
export function fmtSan(san) {
  if (!san) return '';
  if (settings.notation === 'figurine') return san.replace(/[KQRBN]/g, (c) => FIG[c]);
  return san;
}
export const numLabel = (ply, force) => (ply % 2 === 0 ? `${ply / 2 + 1}.` : force ? `${(ply - 1) / 2 + 1}…` : '');

export function createMoveList(ed) {
  const el = h('div.moves');
  const els = new Map();

  const nags = (n) => (n.nags || []).map((g) => NAG_SYMBOL[g] || '').join('');
  const tagCls = (n) => (n.tags || []).filter((t) => t === 'trap' || t === 'gambit').map((t) => '.tag-' + t).join('');

  function mv(n, withNum, cls = '') {
    const ply = n.ply - 1;
    const kids = [];
    if (withNum) kids.push(h('span.vnum', numLabel(ply, true)));
    if (settings.listBadges && n.cls && n.cls !== 'good' && n.cls !== 'excellent') { const b = badgeEl(n.cls); if (b) kids.push(b); }
    kids.push(h('span.san', fmtSan(n.san)));
    const g = nags(n);
    if (g) kids.push(h('span.g', g));
    if (n.tags?.includes('key')) kids.push(h('span.key-dot', { title: 'Key move' }));
    const e = h('span.mv' + cls + tagCls(n) + (ed.op.isMine(n.id) ? '.mine' : ''), { dataset: { id: n.id }, title: n.comment ? n.comment.slice(0, 140) : '' }, kids);
    e.addEventListener('click', () => ed.goto(n.id));
    e.addEventListener('contextmenu', (ev) => ed.nodeMenu(ev, n.id));
    els.set(n.id, e);
    return e;
  }

  const cmtText = (n) => (settings.showComments && n.comment ? n.comment : '');

  /** Render the continuation below `parentId` into `box` (inline text with nested variations). */
  function seq(box, parentId, needNum, depth) {
    let p = ed.op.node(parentId);
    while (p && p.children.length) {
      const [mainId, ...alts] = p.children;
      const m = ed.op.node(mainId);
      box.append(mv(m, needNum || (m.ply - 1) % 2 === 0));
      needNum = false;
      const c = cmtText(m);
      if (c) { box.append(h('span.cmt', c)); needNum = true; }
      for (const a of alts) { box.append(variation(a, depth + 1)); needNum = true; }
      p = m;
    }
  }

  function variation(id, depth) {
    const n = ed.op.node(id);
    const v = settings.moveList === 'inline' ? h('span.ivar') : h('div.var');
    v.append(mv(n, true));
    const c = cmtText(n);
    if (c) v.append(h('span.cmt', c));
    seq(v, id, !!c, depth);
    return v;
  }

  function renderInline() {
    const box = h('div.inline-moves');
    if (cmtText(ed.op.root)) box.append(h('div.cmt-row', ed.op.root.comment));
    seq(box, 'r', true, 0);
    el.append(box);
  }

  function renderColumns() {
    const op = ed.op;
    const main = h('div.mainline');
    if (cmtText(op.root)) main.append(h('div.cmt-row', op.root.comment));
    let p = op.root;
    let needRow = true;
    while (p.children.length) {
      const [mainId, ...alts] = p.children;
      const m = op.node(mainId);
      const ply = m.ply - 1;
      const white = ply % 2 === 0;
      if (white) main.append(h('div.num', `${ply / 2 + 1}`), mv(m, false));
      else {
        if (needRow) main.append(h('div.num', `${(ply - 1) / 2 + 1}`), h('span.mv.empty', '…'));
        main.append(mv(m, false));
      }
      needRow = false;
      const c = cmtText(m);
      if (c || alts.length) {
        if (white) main.append(h('span.mv.empty'));
        if (c) main.append(h('div.cmt-row', c));
        if (alts.length) {
          const block = h('div.block');
          for (const a of alts) block.append(variation(a, 1));
          main.append(block);
        }
        needRow = white;
      }
      p = m;
    }
    if (!op.root.children.length) main.append(h('div.cmt-row.empty-hint', 'Play a move on the board to start. Moves for both sides are added to the tree; play a different move anywhere to create a variation.'));
    el.append(main);
  }

  function render() {
    clear(el);
    els.clear();
    el.classList.toggle('inline', settings.moveList === 'inline');
    if (settings.moveList === 'inline') renderInline(); else renderColumns();
    highlight(true);
  }

  let lastOn = null;
  function highlight(scroll = true) {
    if (lastOn) lastOn.classList.remove('on');
    const e = els.get(ed.cur);
    lastOn = e || null;
    if (e) {
      e.classList.add('on');
      if (scroll) {
        const box = el.closest('.body') || el.parentElement;
        if (box) {
          const r = e.getBoundingClientRect(), br = box.getBoundingClientRect();
          if (r.top < br.top + 4 || r.bottom > br.bottom - 4) box.scrollTop += r.top - br.top - br.height / 2 + r.height / 2;
        }
      }
    }
  }

  /** Refresh one move's badge/tags without rebuilding everything. */
  function refreshNode(id) {
    const old = els.get(id);
    if (!old) return;
    const n = ed.op.node(id);
    const withNum = !!old.querySelector('.vnum');
    const fresh = mv(n, withNum, old.classList.contains('on') ? '.on' : '');
    old.replaceWith(fresh);
    if (lastOn === old) lastOn = fresh;
  }

  return { el, render, highlight, refreshNode };
}
