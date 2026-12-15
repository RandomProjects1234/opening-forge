// The opening editor: board, move tree, live engine, what real players play,
// notes, opening settings and trap scanning, with undo/redo and autosave.
import { h, clear, toast, confirmBox, debounce, put, plural } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { BoardView } from '../ui/board.js';
import { contextMenu } from '../ui/menu.js';
import { repo } from '../rep/repo.js';
import { startPlyOf, NODE_TAGS } from '../rep/repertoire.js';
import { lineText } from '../rep/pgn.js';
import { nameAt, nameForBoards, isBook } from '../rep/openings.js';
import { settings, setSetting, onSettings } from '../settings.js';
import { ready } from '../state.js';
import { human } from '../human/human.js';
import { winProb, fmtScore } from '../engine/stockfish.js';
import { uci as uciOf, Board, START_FEN } from '../core/board.js';
import { sound } from '../ui/sound.js';
import { createMoveList } from '../editor/movelist.js';
import { createEnginePanel } from '../editor/engine-panel.js';
import { createHumanPanel } from '../editor/human-panel.js';
import { createNotesPanel } from '../editor/notes-panel.js';
import { createOpeningPanel } from '../editor/opening-panel.js';
import { gradeNode } from '../analysis/grade.js';
import { exportPgn } from '../rep/export.js';
import { local } from '../store.js';
import { fmtN } from '../ui/dom.js';

export async function render(view, { args, params }) {
  await ready.repo;
  const op = await repo.get(args[0]);
  if (!op) {
    view.append(h('div.page', h('div.empty', icon('openings'), h('h2', 'Opening not found'), h('p.muted', 'It may have been deleted.'), h('a.btn.primary', { href: '#/' }, 'Back to my openings'))));
    return null;
  }
  await ready.openings;
  const ed = createEditor(op, params);
  view.append(ed.el);
  ed.start();
  return { destroy: () => ed.destroy(), onKey: (e) => ed.onKey(e) };
}

function createEditor(op, params) {
  const ed = { op, cur: params.node && op.node(params.node) ? params.node : op.node(op.cursor) ? op.cursor : 'r', destroyed: false };
  const undo = [], redo = [];

  // ---------------------------------------------------------------- board column
  ed.board = new BoardView({
    orientation: settings.autoFlip === false ? 'white' : op.side, movable: 'both',
    onMove: (u) => ed.play(u, true),
    onShapes: (shapes) => { const n = op.node(ed.cur); if (!n) return; ed.checkpoint(); n.shapes = shapes; ed.dirty({}); },
  });
  const evalBlack = h('div.black', { style: { height: '50%' } });
  const evalTop = h('span.lab.top', ''), evalBot = h('span.lab.bot', '');
  const evalbar = h('div.evalbar' + (settings.evalBar ? '' : '.hidden'), evalBlack, h('div.white'), evalTop, evalBot);
  const nameLine = h('div.opening-name');
  const engineBtn = h('button.icon-btn' + (settings.engineOn ? '.on' : ''), { title: `Engine on/off (${settings.keys.engine.toUpperCase()})`, onclick: () => toggleEngine() }, icon('engine'));
  const tools = h('div.board-tools',
    h('button.icon-btn', { title: 'Start (↑)', onclick: () => ed.goto('r') }, icon('first')),
    h('button.icon-btn', { title: 'Back (←)', onclick: () => prev() }, icon('prev')),
    h('button.icon-btn', { title: 'Forward (→)', onclick: () => next() }, icon('next')),
    h('button.icon-btn', { title: 'End of line (↓)', onclick: () => ed.goto(op.lineEnd(ed.cur)) }, icon('last')),
    h('span.tool-sep'),
    h('button.icon-btn', { title: 'Flip board (F)', onclick: () => flip() }, icon('flip')),
    engineBtn,
    h('button.icon-btn', { title: 'Play the engine move (Space)', onclick: () => playBest() }, icon('lightning')),
    h('button.icon-btn' + (settings.blindfold ? '.on' : ''), { title: 'Blindfold', onclick: (e) => { setSetting('blindfold', !settings.blindfold); e.currentTarget.classList.toggle('on', settings.blindfold); } }, icon('eyeoff')),
    h('div.spacer'),
    h('a.btn.small', { href: `#/train/${op.id}`, title: 'Train this opening (T)' }, icon('train'), 'Train'));
  const boardCol = h('div.board-col', h('div.board-area', evalbar, ed.board.el), tools, nameLine);

  // ---------------------------------------------------------------- right column
  const list = createMoveList(ed);
  ed.list = list;
  const titleIn = h('input', { type: 'text', value: op.name, title: 'Rename', oninput: (e) => { op.name = e.target.value; ed.dirty({}); } });
  const sideChip = h('span.chip');
  const undoBtn = h('button.icon-btn', { title: 'Undo (Ctrl+Z)', onclick: () => doUndo() }, svgUndo());
  const redoBtn = h('button.icon-btn', { title: 'Redo (Ctrl+Y)', onclick: () => doRedo() }, svgRedo());
  const head = h('div.panel.head-panel',
    h('div.head', h('span.color-dot.big', { style: { background: op.color } }), h('div.op-title.grow', titleIn), sideChip, undoBtn, redoBtn,
      h('button.icon-btn', { title: 'Export PGN', onclick: () => exportPgn(op) }, icon('download')),
      h('a.icon-btn', { href: '#/', title: 'All openings' }, icon('x'))));
  const movesHead = h('div.head', h('b', 'Moves'), h('span.chip', { id: 'move-count' }), h('div.spacer'),
    h('div.btn-group', [['columns', 'Table'], ['inline', 'Text']].map(([v, l]) => h('button' + (settings.moveList === v ? '.on' : ''), { onclick: (e) => { setSetting('moveList', v); for (const b of e.currentTarget.parentElement.children) b.classList.toggle('on', b === e.currentTarget); list.render(); } }, l))));
  const movesBody = h('div.body', list.el);
  const movesPanel = h('div.panel.flex.moves-panel', movesHead, movesBody);

  const enginePanel = createEnginePanel(ed);
  const humanPanel = createHumanPanel(ed);
  const notesPanel = createNotesPanel(ed);
  const openingPanel = createOpeningPanel(ed);
  ed.notes = notesPanel;
  const trapsBox = h('div.traps-tab');
  let trapsPanel = null, trapsLoad = null;

  const TABS = [
    { id: 'analysis', label: 'Analysis', icon: 'engine', el: h('div.col', enginePanel.el, h('hr'), humanPanel.el), update: () => humanPanel.update() },
    { id: 'notes', label: 'Notes', icon: 'edit', el: notesPanel.el, update: () => notesPanel.update() },
    { id: 'opening', label: 'Opening', icon: 'openings', el: openingPanel.el, update: () => openingPanel.update() },
    { id: 'traps', label: 'Traps', icon: 'trap', el: trapsBox, update: async () => {
      // one shared load: two quick updates must not build the panel twice
      trapsLoad ||= import('../editor/traps-panel.js').then((m) => { trapsPanel = m.createTrapsPanel(ed); trapsBox.append(trapsPanel.el); });
      await trapsLoad;
      trapsPanel.update();
    } },
  ];
  let tab = local.get('editorTab', 'analysis');
  if (!TABS.some((t) => t.id === tab)) tab = 'analysis';
  const tabBar = h('div.tabs.panel-tabs');
  const tabBody = h('div.body');
  function showTab(id) {
    tab = id;
    local.set('editorTab', id);
    clear(tabBar); clear(tabBody);
    for (const t of TABS) tabBar.append(h('button' + (t.id === id ? '.on' : ''), { onclick: () => showTab(t.id) }, icon(t.icon), t.label));
    const t = TABS.find((x) => x.id === id);
    tabBody.append(t.el);
    t.update();
  }
  ed.showTab = showTab;
  const toolsPanel = h('div.panel.tools-panel', tabBar, tabBody);
  const right = h('div.right', head, movesPanel, toolsPanel);
  ed.el = h('div.editor', boardCol, right);

  // ---------------------------------------------------------------- state changes
  ed.setEval = (cpW, mateW) => {
    if (cpW === null || cpW === undefined) { evalBlack.style.height = '50%'; evalTop.textContent = evalBot.textContent = ''; return; }
    const w = winProb(cpW);
    evalBlack.style.height = ((1 - w) * 100).toFixed(1) + '%';
    const txt = fmtScore(cpW, mateW).replace('+', '');
    const flipped = ed.board.orientation === 'black';
    const whiteBetter = cpW >= 0;
    // label sits on the side that is better
    evalTop.textContent = whiteBetter === flipped ? txt : '';
    evalBot.textContent = whiteBetter !== flipped ? txt : '';
  };

  ed.checkpoint = () => {
    undo.push(JSON.stringify(op.toJSON()));
    if (undo.length > 100) undo.shift();
    redo.length = 0;
    syncUndo();
  };
  function restore(json) {
    const j = JSON.parse(json);
    Object.assign(op, { name: j.name, side: j.side, startFen: j.startFen, about: j.about, mnemonic: j.mnemonic, tags: j.tags, color: j.color, seq: j.seq, nodes: j.nodes });
    op._boards.clear(); op._moves.clear(); op._keys = null;
    if (!op.node(ed.cur)) ed.cur = 'r';
    titleIn.value = op.name;
    ed.refreshAll();
    ed.dirty({});
  }
  function doUndo() { if (!undo.length) return; redo.push(JSON.stringify(op.toJSON())); restore(undo.pop()); syncUndo(); }
  function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(op.toJSON())); restore(redo.pop()); syncUndo(); }
  function syncUndo() { undoBtn.disabled = !undo.length; redoBtn.disabled = !redo.length; }

  const renderListSoon = debounce(() => { if (!ed.destroyed) { list.render(); updateCount(); } }, 250);
  ed.dirty = ({ list: relist, node, delay } = {}) => {
    op.touch();
    if (relist) renderListSoon();
    if (node) list.refreshNode(node);
    repo.saveSoon(op, delay || 500);
  };
  ed.refreshAll = () => { list.render(); updateCount(); ed.goto(ed.cur, { quiet: true }); };
  ed.titleChanged = () => { if (document.activeElement !== titleIn) titleIn.value = op.name; };
  ed.sideChanged = () => {
    if (settings.autoFlip !== false) { ed.board.setOrientation(op.side); evalbar.classList.toggle('flip', op.side === 'black'); }
    syncSide(); list.render(); ed.setEval(null); enginePanel.update();
  };
  ed.resetStart = (fen) => {
    ed.checkpoint();
    const b = Board.fromFen(fen);
    op.startFen = b.fen();
    op.nodes = { r: { id: 'r', parent: null, children: [], ply: startPlyOf(op.startFen), comment: op.root.comment || '' } };
    op.seq = 1;
    op._boards.clear(); op._moves.clear(); op._keys = null;
    ed.cur = 'r';
    ed.refreshAll();
    ed.dirty({});
  };
  ed.regrade = (id) => { gradeNode(op, id); };
  ed.evalChanged = (id) => {
    const touched = [];
    if (gradeNode(op, id)) touched.push(id);
    for (const c of op.node(id).children) if (gradeNode(op, c)) touched.push(c);
    for (const t of touched) list.refreshNode(t);
    if (touched.includes(ed.cur)) { const n = op.node(ed.cur); ed.board.setBadge(n.uci.slice(2, 4), n.cls); if (tab === 'notes') notesPanel.update(); }
    repo.saveSoon(op, 1500);
  };

  function syncSide() { sideChip.textContent = op.side === 'white' ? '♔ White' : '♚ Black'; sideChip.className = 'chip side-' + op.side; }
  function updateCount() { const c = document.getElementById('move-count'); if (c) c.textContent = `${plural(op.size, 'move')} · ${plural(op.leaves().length, 'line')}`; }

  // ---------------------------------------------------------------- navigation
  ed.goto = (id, opts = {}) => {
    if (!op.node(id)) return;
    const prevId = ed.cur;
    ed.cur = id;
    op.cursor = id;
    const n = op.node(id);
    const b = op.boardAt(id);
    ed.board.setPosition(b, n.uci || null, { shapes: n.shapes || [] });
    ed.board.setBadge(n.uci ? n.uci.slice(2, 4) : null, n.cls);
    if (opts.sound && n.parent === prevId && n.uci) sound.forMove(op.boardAt(n.parent), op.moveOf(id));
    list.highlight(!opts.noScroll);
    updateName(b);
    enginePanel.update();
    const t = TABS.find((x) => x.id === tab);
    if (t && tab !== 'opening') t.update();
    if (!opts.quiet) repo.saveSoon(op, 2000);
  };

  ed.play = (u, fromBoard = false) => {
    const b = op.boardAt(ed.cur);
    const m = b.parseUci(u);
    if (!m) { if (fromBoard) ed.board.setPosition(b, op.node(ed.cur).uci); return null; }
    const canon = uciOf(m);
    const existing = op.node(ed.cur).children.find((c) => op.node(c).uci === canon);
    if (existing) { if (!fromBoard) sound.forMove(b, m); ed.goto(existing); return existing; }
    ed.checkpoint();
    const r = op.addMove(ed.cur, canon);
    if (!r) return null;
    if (!fromBoard) sound.forMove(b, m);
    list.render();
    updateCount();
    ed.goto(r.id);
    ed.dirty({});
    return r.id;
  };

  function next() {
    const c = op.mainChild(ed.cur);
    if (c) ed.goto(c.id, { sound: true });
  }
  function prev() { const n = op.node(ed.cur); if (n.parent) ed.goto(n.parent); }
  function sibling(dir) {
    const n = op.node(ed.cur);
    if (!n.parent) return;
    const sibs = op.node(n.parent).children;
    const i = sibs.indexOf(n.id);
    const j = (i + dir + sibs.length) % sibs.length;
    if (j !== i) ed.goto(sibs[j]);
  }
  function flip() { ed.board.flip(); evalbar.classList.toggle('flip', ed.board.orientation === 'black'); enginePanel.update(); }
  function toggleEngine() { setSetting('engineOn', !settings.engineOn); }
  function playBest() { const u = enginePanel.best(); if (u) ed.play(u); else toast('The engine has no move yet'); }

  function updateName(b) {
    clear(nameLine);
    const exact = nameAt(b);
    const boards = [Board.fromFen(op.startFen), ...op.path(ed.cur).map((x) => op.boardAt(x))];
    const deepest = exact || nameForBoards(boards);
    const book = isBook(b);
    if (deepest) put(nameLine, h('span.chip' + (book ? '.book' : ''), deepest.eco), h('b', deepest.name), book ? null : h('span.dim', '(left the book)'));
    else if (ed.cur === 'r') nameLine.append(h('span.dim', 'Start position'));
    if (human.tree) {
      const e = human.tree.get(b.key());
      const games = e ? e.n.reduce((a, c) => a + c, 0) : 0;
      if (games) nameLine.append(h('span.chip', { title: 'Times this position was reached in the bundled Lichess games' }, `${fmtN(games)} games`));
      else if (ed.cur !== 'r' && op.startFen === START_FEN && op.node(ed.cur).ply - op.root.ply <= 26) nameLine.append(h('span.chip.novel', { title: 'Not reached in the bundled real games (they cover popular positions up to move 14)' }, 'rare or new'));
    }
    const same = op.samePosition(ed.cur);
    if (same.length) nameLine.append(h('button.chip.accent', { title: 'The same position is reached by another line in this opening', onclick: () => ed.goto(same[0]) }, `transposes: ${lineText(op, same[0]).split(' ').slice(-3).join(' ')}`));
  }

  // ---------------------------------------------------------------- context menu
  ed.nodeMenu = (ev, id) => {
    const n = op.node(id);
    const isMain = op.isMainline(id);
    const idx = op.node(n.parent).children.indexOf(id);
    contextMenu(ev, [
      { title: lineText(op, id).split(' ').slice(-2).join(' ') },
      !isMain ? { label: 'Make main line', icon: 'star', run: () => { ed.checkpoint(); op.makeMain(id); ed.refreshAll(); ed.dirty({}); } } : null,
      idx > 0 ? { label: 'Move variation up', icon: 'upload', run: () => { ed.checkpoint(); op.promote(id); ed.refreshAll(); ed.dirty({}); } } : null,
      { label: 'Delete from here', icon: 'trash', danger: true, hint: 'Del', run: () => deleteNode(id) },
      { sep: true },
      ...['trap', 'gambit', 'key', 'skip'].map((t) => ({ label: NODE_TAGS[t].label, checked: (n.tags || []).includes(t), run: () => { ed.checkpoint(); n.tags = (n.tags || []).includes(t) ? n.tags.filter((x) => x !== t) : [...(n.tags || []), t]; ed.dirty({ node: id }); if (tab === 'notes') notesPanel.update(); } })),
      { sep: true },
      { label: 'Write a note', icon: 'edit', run: () => { ed.goto(id); showTab('notes'); setTimeout(() => notesPanel.focus(), 30); } },
      { label: 'Explain this move', icon: 'wand', run: () => { ed.goto(id); showTab('notes'); notesPanel.explain(op.node(id)); } },
      { label: 'Find traps from here', icon: 'trap', run: () => { ed.goto(id); showTab('traps'); } },
      { label: 'Copy line', icon: 'copy', run: () => { navigator.clipboard?.writeText(lineText(op, id)); toast('Copied'); } },
    ]);
  };

  async function deleteNode(id) {
    if (id === 'r') return;
    let count = 0;
    op.walk(() => { count++; }, id);
    if (count > 6 && !(await confirmBox('Delete these moves?', `This removes ${count} moves (the move and everything after it). You can undo with Ctrl+Z.`, 'Delete', true))) return;
    ed.checkpoint();
    const parent = op.node(id).parent;
    op.deleteNode(id);
    if (!op.node(ed.cur)) ed.cur = parent;
    list.render();
    updateCount();
    ed.goto(op.node(ed.cur) ? ed.cur : parent);
    ed.dirty({});
  }

  // ---------------------------------------------------------------- keys
  ed.onKey = (e) => {
    const k = settings.keys;
    if (e.ctrlKey || e.metaKey) {
      const lk = String(e.key).toLowerCase();
      if (lk === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
      else if (lk === 'y' || (lk === 'z' && e.shiftKey)) { e.preventDefault(); doRedo(); }
      else if (lk === 's') { e.preventDefault(); repo.save(op).then(() => toast('Saved', 'good'), () => {}); }
      return;
    }
    if (e.shiftKey && e.key === 'ArrowDown') { e.preventDefault(); sibling(1); return; }
    if (e.shiftKey && e.key === 'ArrowUp') { e.preventDefault(); sibling(-1); return; }
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === k.next) { e.preventDefault(); next(); }
    else if (key === k.prev) { e.preventDefault(); prev(); }
    else if (key === k.first) { e.preventDefault(); ed.goto('r'); }
    else if (key === k.last) { e.preventDefault(); ed.goto(op.lineEnd(ed.cur)); }
    else if (key === k.flip) flip();
    else if (key === k.engine) toggleEngine();
    else if (key === k.best) { e.preventDefault(); playBest(); }
    else if (key === k.comment) { e.preventDefault(); showTab('notes'); setTimeout(() => notesPanel.focus(), 20); }
    else if (key === k.del) deleteNode(ed.cur);
    else if (key === k.train) location.hash = `#/train/${op.id}`;
  };

  // ---------------------------------------------------------------- lifecycle
  const offSettings = onSettings((key) => {
    if (['coords', 'animation', 'showDests', 'highlightLast', 'highlightCheck', 'rookCastle', 'drawOnBoard', 'blindfold', '*'].includes(key)) ed.board.refreshSettings();
    if (['notation', 'listBadges', 'showComments', 'moveList', '*'].includes(key)) list.render();
    if (key === 'evalBar') evalbar.classList.toggle('hidden', !settings.evalBar);
    if (['engineDepth', 'engineLines', 'engineArrows'].includes(key)) enginePanel.update(true);
    if (key === 'engineOn' || key === '*') { engineBtn.classList.toggle('on', !!settings.engineOn); enginePanel.update(); }
    if (key === 'boardBadges') ed.goto(ed.cur, { quiet: true });
  });
  const offHuman = () => {};
  ready.human.then(() => { if (!ed.destroyed) { updateName(op.boardAt(ed.cur)); } });

  ed.start = () => {
    syncSide();
    syncUndo();
    if (ed.board.orientation === 'black') evalbar.classList.add('flip');
    list.render();
    updateCount();
    showTab(tab);
    ed.goto(ed.cur, { quiet: true });
  };
  ed.destroy = () => {
    ed.destroyed = true;
    enginePanel.stop();
    offSettings(); offHuman();
    repo.saveSoon(op, 10);
    ed.board.destroy();
  };
  return ed;
}

function svgUndo() { const s = icon('refresh'); s.style.transform = 'scaleX(-1)'; return s; }
function svgRedo() { return icon('refresh'); }
