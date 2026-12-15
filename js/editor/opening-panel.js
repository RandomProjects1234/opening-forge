// Opening-level settings: name, side, colour, tags, intro, mnemonic, stats,
// whole-tree tools (grade, explain) and exports.
import { h, clear, toast, confirmBox, promptBox } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { OPENING_COLORS } from '../rep/repertoire.js';
import { Board } from '../core/board.js';
import { repo } from '../rep/repo.js';
import { exportPgn, exportEnCroissant, exportStudy, exportJson, exportLesson, shareLink } from '../rep/export.js';
import { gradeOpening } from '../analysis/grade.js';
import { describe } from '../analysis/explain.js';
import { settings } from '../settings.js';

export function createOpeningPanel(ed) {
  const el = h('div.opening-panel.col');
  // grading runs for a while: keep its state outside update() so a re-render shows it
  let grading = null, gradeMsg = '', gradeBtn = null, progressEl = null;
  const setMsg = (t) => { gradeMsg = t; if (progressEl) progressEl.textContent = t; };
  const syncGradeBtn = () => {
    if (!gradeBtn) return;
    gradeBtn.className = 'btn small' + (grading ? ' danger' : '');
    clear(gradeBtn);
    gradeBtn.append(icon(grading ? 'stop' : 'engine'), grading ? 'Stop grading' : 'Grade every move');
  };

  async function changeStart() {
    let fen = ed.op.startFen;
    for (;;) {
      const typed = await promptBox('Start position', 'FEN', fen, { note: 'Changing the start position removes every move.', ok: 'Use this position' });
      if (!typed || !typed.trim()) return;
      try { fen = Board.fromFen(typed.trim()).fen(); break; } catch (e) { toast(e.message, 'bad', 4200); fen = typed.trim(); }
    }
    if (fen === ed.op.startFen) return;
    if (ed.op.size && !(await confirmBox('Remove all moves?', 'A new start position needs an empty tree.', 'Remove moves', true))) return;
    ed.resetStart(fen);
    update();
  }

  function update() {
    const op = ed.op;
    clear(el);
    const st = op.stats();
    const name = h('input', { type: 'text', value: op.name, oninput: (e) => { op.name = e.target.value; ed.titleChanged(); ed.dirty({}); } });
    const tags = h('input', { type: 'text', value: op.tags.join(', '), placeholder: 'gambit, e4, blitz…', onchange: (e) => { op.tags = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); ed.dirty({}); } });
    const about = h('textarea', { rows: 3, placeholder: 'What is the idea? Who is it for?' }, op.about || '');
    about.addEventListener('input', () => { op.about = about.value; ed.dirty({}); });
    const mnem = h('input', { type: 'text', value: op.mnemonic || '', placeholder: 'e.g. T-O-M: Target, Offer, Mate', oninput: (e) => { op.mnemonic = e.target.value; ed.dirty({}); } });
    const colors = h('div.row.wrap', { style: { gap: '6px' } }, OPENING_COLORS.map((c) => h('button.color-dot' + (op.color === c ? '.on' : ''), { style: { background: c }, title: c, onclick: () => { op.color = c; ed.dirty({}); update(); } })));
    const sideBtns = h('div.btn-group', ['white', 'black'].map((s) => h('button' + (op.side === s ? '.on' : ''), { onclick: () => { if (op.side !== s) { op.side = s; ed.sideChanged(); ed.dirty({}); update(); } } }, s === 'white' ? '♔ White' : '♚ Black')));
    const progress = progressEl = h('div.small.dim', gradeMsg);
    gradeBtn = h('button', { onclick: () => grade() });
    syncGradeBtn();
    el.append(
      h('label.field', 'Name', name),
      h('div.row.wrap', h('div.field-inline', h('span.lbl', 'I play'), sideBtns), h('div.field-inline', h('span.lbl', 'Colour'), colors)),
      h('label.field', 'Tags', tags),
      h('label.field', 'About', about),
      h('label.field', 'Mnemonic', mnem),
      h('div.stat-row',
        stat(st.moves, 'moves'), stat(st.mine, 'your moves'), stat(st.lines, 'lines'), stat(st.depth, 'plies deep'), stat(st.traps, 'traps')),
      h('div.lbl', 'Tools'),
      h('div.row.wrap', { style: { gap: '6px' } },
        gradeBtn,
        h('button.btn.small', { onclick: explainAll }, icon('wand'), 'Write missing notes'),
        h('a.btn.small', { href: `#/traps/${op.id}` }, icon('trap'), 'Find traps'),
        h('a.btn.small', { href: `#/train/${op.id}` }, icon('train'), 'Train')),
      progress,
      h('div.lbl', 'Export'),
      h('div.row.wrap', { style: { gap: '6px' } },
        h('button.btn.small', { onclick: () => exportPgn(op) }, icon('pgn'), 'PGN'),
        h('button.btn.small', { title: 'A .pgn + .info pair (zipped) for the En Croissant repertoire folder', onclick: () => exportEnCroissant(op) }, icon('download'), 'En Croissant'),
        h('button.btn.small', { title: 'One chapter per branch, ready for a Lichess study import', onclick: () => { const n = exportStudy(op); toast(`${n} chapter${n === 1 ? '' : 's'} saved`); } }, icon('download'), 'Lichess study'),
        h('button.btn.small', { title: 'A printable page with every line, diagrams and a cheat sheet', onclick: () => exportLesson(op) }, icon('download'), 'Lesson page'),
        h('button.btn.small', { onclick: () => exportJson(op) }, icon('download'), 'Backup (JSON)'),
        h('button.btn.small', { onclick: async () => { try { const url = await shareLink(op); await navigator.clipboard?.writeText(url); toast(url.length > 8000 ? 'Link copied (it is long: big openings work better as PGN files)' : 'Share link copied', 'good'); } catch (e) { toast('Could not make a link: ' + e.message, 'bad'); } } }, icon('share'), 'Copy share link')),
      h('div.lbl', 'Manage'),
      h('div.row.wrap', { style: { gap: '6px' } },
        h('button.btn.small', { onclick: async () => { const c = op.clone(); c.name = op.name + ' (copy)'; await repo.save(c); toast('Copy saved'); location.hash = `#/edit/${c.id}`; } }, icon('copy'), 'Duplicate'),
        h('button.btn.small', { onclick: () => changeStart() }, icon('board'), 'Start position'),
        h('button.btn.small.danger', { onclick: async () => { if (await confirmBox('Delete opening?', `"${op.name}" and its training progress will be deleted. This cannot be undone.`, 'Delete', true)) { await repo.remove(op.id); location.hash = '#/'; } } }, icon('trash'), 'Delete')),
    );
  }

  async function grade() {
    if (grading) { grading.stop = true; setMsg('Stopping…'); return; }
    const token = grading = { stop: false };
    setMsg('Analysing…');
    syncGradeBtn();
    let counts = null;
    try {
      counts = await gradeOpening(ed.op, { depth: settings.batchDepth, stale: () => token.stop || ed.destroyed, onProgress: (d, t) => setMsg(`Analysing positions: ${d} / ${t}`) });
    } catch (e) {
      grading = null; syncGradeBtn();
      setMsg('Grading failed: ' + (e?.message || e));
      return;
    }
    grading = null;
    syncGradeBtn();
    if (!counts) { setMsg('Stopped.'); return; }
    ed.dirty({ list: true });
    ed.refreshAll();
    const order = ['brilliant', 'great', 'best', 'book', 'excellent', 'good', 'sacrifice', 'inaccuracy', 'miss', 'mistake', 'blunder'];
    const parts = order.filter((k) => counts[k]).map((k) => `${counts[k]} ${k}`);
    setMsg(parts.length ? 'Done: ' + parts.join(', ') : 'Done: nothing new to grade.');
  }

  function explainAll() {
    ed.checkpoint();
    let n = 0;
    ed.op.walk((node) => {
      if (node.id === 'r' || node.comment) return;
      const before = ed.op.boardAt(node.parent);
      const m = ed.op.moveOf(node.id);
      const p = ed.op.node(node.parent);
      const prev = p.parent ? ed.op.moveOf(p.id) : 0;
      const d = describe(before, m, prev, node.tags?.includes('gambit') ? { type: 'offer' } : { type: 'normal' });
      node.comment = d.note;
      if (!node.shapes?.length && d.arrows.length) node.shapes = d.arrows.slice(0, 2);
      n++;
    });
    ed.dirty({ list: true });
    ed.refreshAll();
    toast(n ? `Wrote ${n} notes. Edit them in the Notes tab.` : 'Every move already has a note.');
  }

  return { el, update };
}

const stat = (v, l) => h('div.stat', h('b', String(v)), h('span', l));
