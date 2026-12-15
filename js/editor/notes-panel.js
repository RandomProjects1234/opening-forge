// Notes for the current move: comment, NAG symbols, tags, grade override,
// auto-explain, arrows.
import { h, clear, toast, put } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { CLS, badgeEl } from '../ui/board.js';
import { NAG_SYMBOL, NAG_NAME, MOVE_NAGS, POS_NAGS, IDEA_NAGS, NODE_TAGS } from '../rep/repertoire.js';
import { describe } from '../analysis/explain.js';
import { lineText } from '../rep/pgn.js';
import { pct } from '../ui/dom.js';

export function createNotesPanel(ed) {
  const title = h('div.row.sub-head');
  const ta = h('textarea.note-box', { rows: 4, placeholder: 'A note for this move. It shows in the move list, the trainer and every export.' });
  const nagBox = h('div.col', { style: { gap: '6px' } });
  const tagBox = h('div.row.wrap', { style: { gap: '6px' } });
  const gradeBox = h('div.row.wrap', { style: { gap: '8px' } });
  const tools = h('div.row.wrap', { style: { gap: '6px' } });
  const el = h('div.notes-panel.col', title, ta, h('div.lbl', 'Symbols'), nagBox, h('div.lbl', 'Tags'), tagBox, h('div.lbl', 'Grade'), gradeBox, tools);

  // one undo step per typing burst, taken on the first keystroke (focusing alone
  // must not add a step: that would also throw away the redo history)
  let editing = null, marked = false;
  ta.addEventListener('focus', () => { editing = ed.cur; marked = false; });
  ta.addEventListener('input', () => {
    const n = ed.op.node(ed.cur);
    if (!n) return;
    if (!marked || editing !== ed.cur) { ed.checkpoint(); marked = true; editing = ed.cur; }
    n.comment = ta.value;
    ed.dirty({ list: true, delay: 600 });
  });
  ta.addEventListener('blur', () => { editing = null; marked = false; });

  function nagButton(g, n, group) {
    const on = (n.nags || []).includes(g);
    return h('button' + (on ? '.on' : ''), {
      title: NAG_NAME[g],
      onclick: () => {
        ed.checkpoint();
        let nags = (n.nags || []).filter((x) => x !== g);
        if (!on) { if (group !== IDEA_NAGS) nags = nags.filter((x) => !group.includes(x)); nags.push(g); }
        n.nags = nags.sort((a, b) => a - b);
        ed.dirty({ list: true, node: n.id });
        update();
      },
    }, NAG_SYMBOL[g]);
  }

  function update() {
    const id = ed.cur;
    const n = ed.op.node(id);
    const isRoot = id === 'r';
    clear(title);
    put(title, h('b', isRoot ? 'Opening introduction' : `Note on ${lineText(ed.op, id).split(' ').slice(-1)[0]}`), h('div.spacer'),
      !isRoot && ed.op.isMine(id) ? h('span.chip.accent', 'your move') : !isRoot ? h('span.chip', 'their move') : null);
    if (editing !== id || document.activeElement !== ta) ta.value = n.comment || '';
    ta.placeholder = isRoot ? 'What is this opening about? Shown before the first move.' : 'A note for this move. It shows in the move list, the trainer and every export.';
    clear(nagBox); clear(tagBox); clear(gradeBox); clear(tools);
    if (isRoot) { nagBox.append(h('div.small.dim', 'Pick a move to add symbols, tags and a grade.')); }
    else {
      nagBox.append(h('div.nag-bar', MOVE_NAGS.map((g) => nagButton(g, n, MOVE_NAGS))), h('div.nag-bar', POS_NAGS.map((g) => nagButton(g, n, POS_NAGS))), h('div.nag-bar', IDEA_NAGS.map((g) => nagButton(g, n, IDEA_NAGS))));
      for (const [t, info] of Object.entries(NODE_TAGS)) {
        const on = (n.tags || []).includes(t);
        tagBox.append(h('button.tag-btn' + (on ? '.on' : ''), { title: info.hint, style: { '--tag': info.color }, onclick: () => { ed.checkpoint(); n.tags = on ? n.tags.filter((x) => x !== t) : [...(n.tags || []), t]; ed.dirty({ list: true, node: n.id }); update(); } }, info.label));
      }
      const g = n.grade;
      put(gradeBox, n.cls ? badgeEl(n.cls) : h('span.dim.small', 'Not graded'), n.cls ? h('b', CLS[n.cls]?.label || n.cls) : null,
        g ? h('span.small.dim', `win chance lost ${pct(g.loss, 1)}${g.sac >= 100 ? ` · gives up ${Math.round(g.sac / 100)} pawn${g.sac >= 150 ? 's' : ''} of material` : ''}`) : null,
        h('div.spacer'),
        h('select.mini-select', { title: 'Set the grade yourself', onchange: (e) => { ed.checkpoint(); const v = e.target.value; if (v === 'auto') { n.clsLocked = false; ed.regrade(n.id); } else { n.cls = v === 'none' ? null : v; n.clsLocked = true; } ed.dirty({ list: true, node: n.id }); ed.board.setBadge(n.uci.slice(2, 4), n.cls); update(); } },
          h('option', { value: 'auto', selected: !n.clsLocked }, 'Auto (engine)'), h('option', { value: 'none', selected: n.clsLocked && !n.cls }, 'No badge'),
          Object.entries(CLS).map(([k, c]) => h('option', { value: k, selected: n.clsLocked && n.cls === k }, c.label))));
      tools.append(
        h('button.btn.small', { title: 'Write a plain-English note from the position', onclick: () => explain(n) }, icon('wand'), 'Explain move'),
        h('button.btn.small', { onclick: () => { ed.checkpoint(); n.shapes = []; ed.board.setUserShapes([]); ed.dirty({}); } }, icon('x'), 'Clear arrows'),
        h('button.btn.small.ghost', { onclick: () => { navigator.clipboard?.writeText(ed.op.boardAt(id).fen()); toast('FEN copied'); } }, icon('copy'), 'FEN'),
        h('button.btn.small.ghost', { onclick: () => { navigator.clipboard?.writeText(lineText(ed.op, id)); toast('Line copied'); } }, icon('copy'), 'Line'));
    }
  }

  function explain(n) {
    const before = ed.op.boardAt(n.parent);
    const m = ed.op.moveOf(n.id);
    const prevNode = ed.op.node(n.parent);
    const prev = prevNode && prevNode.parent ? ed.op.moveOf(prevNode.id) : 0;
    const role = n.tags?.includes('gambit') ? { type: 'offer' } : n.cls === 'blunder' || n.cls === 'mistake' ? { type: 'mistake', blunder: n.cls === 'blunder', punish: 'a strong reply' } : { type: 'normal' };
    const d = describe(before, m, prev, role);
    ed.checkpoint();
    n.comment = n.comment ? `${n.comment} ${d.note}` : d.note;
    if (!n.shapes?.length && d.arrows.length) { n.shapes = d.arrows.slice(0, 3); ed.board.setUserShapes(n.shapes); }
    ed.dirty({ list: true });
    update();
  }

  return { el, update, focus: () => ta.focus(), explain };
}
