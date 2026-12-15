// Library: 43 hand-written lessons (famous gambits and openings, with notes,
// from Gambiteer) and all 3,865 named openings from Lichess, each with a
// preview, real-game popularity and one click to make it yours.
import { h, clear, toast, fmtN, pct, debounce, put, plural } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { createLinePlayer } from '../ui/lineplayer.js';
import { repo } from '../rep/repo.js';
import { parsePgn, graft, sanLine } from '../rep/pgn.js';
import { allOpenings, boardOfEntry, nameAt } from '../rep/openings.js';
import { human, BANDS } from '../human/human.js';
import { ready } from '../state.js';
import { settings } from '../settings.js';
import { Board } from '../core/board.js';
import { segmented } from './home.js';
import { local } from '../store.js';
import { describe } from '../analysis/explain.js';
import { miniBoard } from '../ui/board.js';
import { Opening } from '../rep/repertoire.js';

let lessonsData = null;
let named = null, namedCounted = false;
async function lessons() {
  if (!lessonsData) lessonsData = fetch('data/library.json').then((r) => r.json()).then((j) => j.entries).catch(() => []);
  return lessonsData;
}

const KIND = {
  main: { label: 'Main line', chip: 'accent' },
  declined: { label: 'Declined', chip: '' },
  alternative: { label: 'Alternative', chip: '' },
  trap: { label: 'Trap', chip: 'bad' },
  pitfall: { label: 'Watch out', chip: 'warn' },
};

export async function render(view, { args, params }) {
  await ready.openings;
  const all = await lessons();
  const page = h('div.page.wide');
  view.append(page);
  const st = {
    tab: args[0] === 'named' ? 'named' : 'lessons',
    q: params.q || '', side: local.get('libSide', 'all'), kind: local.get('libKind', 'all'), eco: 'all', sort: local.get('libSort', 'popular'),
    pick: null,
  };

  const player = createLinePlayer({ orientation: 'white' });
  const detail = h('div.col', { style: { gap: '10px' } });
  const preview = h('div.card.lab-preview.col', { style: { gap: '10px' } }, player.el, detail);
  const tabs = h('div.tabs');
  const filters = h('div.row.wrap', { style: { gap: '10px', marginBottom: '14px' } });
  const results = h('div');
  page.append(
    h('div.page-head', h('div.grow', h('h1', 'Library'), h('div.sub', 'Famous gambits and openings with notes, and every named opening with how often real players reach it. Add any of them to your openings in one click.'))),
    tabs,
    h('div.lab-grid', h('div', filters, results), h('div.sticky-col', preview)));

  function drawTabs() {
    clear(tabs);
    for (const [id, label, n] of [['lessons', 'Lessons', all.length], ['named', 'All named openings', allOpenings().length]]) {
      tabs.append(h('button' + (st.tab === id ? '.on' : ''), { onclick: () => { st.tab = id; history.replaceState(null, '', id === 'named' ? '#/library/named' : '#/library'); drawTabs(); drawFilters(); draw(); } }, label, h('span.n', fmtN(n))));
    }
  }

  const search = h('input', { type: 'search', placeholder: 'Search…', value: st.q, style: { width: '240px' } });
  search.addEventListener('input', debounce(() => { st.q = search.value.trim().toLowerCase(); draw(); }, 150));
  function drawFilters() {
    clear(filters);
    search.placeholder = st.tab === 'lessons' ? 'Search gambits and openings…' : 'Search 3,865 names or ECO codes… e.g. "Stafford" or "C44"';
    filters.append(search);
    if (st.tab === 'lessons') {
      filters.append(
        segmented([['all', 'All'], ['white', '♔ White'], ['black', '♚ Black']], st.side, (v) => { st.side = v; local.set('libSide', v); draw(); }),
        segmented([['all', 'Everything'], ['gambit', 'Gambits'], ['solid', 'Openings']], st.kind, (v) => { st.kind = v; local.set('libKind', v); draw(); }));
    } else {
      filters.append(
        segmented([['all', 'All'], ['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D'], ['E', 'E']], st.eco, (v) => { st.eco = v; draw(); }),
        h('select', { style: { width: '170px' }, onchange: (e) => { st.sort = e.target.value; local.set('libSort', st.sort); draw(); } },
          [['popular', 'Most played'], ['eco', 'ECO order'], ['name', 'Name'], ['short', 'Shortest first']].map(([v, l]) => h('option', { value: v, selected: st.sort === v }, l))));
    }
  }

  // ------------------------------------------------------------------ lessons
  function drawLessons() {
    let rows = all.filter((e) => (st.side === 'all' || e.side === st.side) && (st.kind === 'all' || (st.kind === 'gambit') === e.gambit));
    if (st.q) rows = rows.filter((e) => `${e.name} ${e.eco} ${e.tagline} ${e.level}`.toLowerCase().includes(st.q));
    const grid = h('div.grid.lib-grid');
    for (const e of rows) {
      const b = keyBoard(e);
      grid.append(h('div.lib-card' + (st.pick?.id === e.id ? '.on' : ''), { dataset: { id: e.id }, onclick: () => pickLesson(e) },
        h('div.thumb', miniBoard(b.fen(), e.side, null)),
        h('div.col', { style: { gap: '4px', minWidth: 0 } },
          h('div.row', { style: { gap: '6px' } }, h('b.grow', e.name), h('span.chip', e.eco)),
          h('div.small.muted.clamp2', e.tagline),
          h('div.row.wrap', { style: { gap: '5px' } },
            h('span.chip' + (e.side === 'white' ? '.side-white' : '.side-black'), e.side === 'white' ? '♔ White' : '♚ Black'),
            e.gambit ? h('span.chip.accent', 'Gambit') : null,
            h('span.chip', e.level),
            e.lines.some((l) => l.kind === 'trap') ? h('span.chip.bad', 'Traps') : null))));
    }
    results.append(rows.length ? grid : h('div.empty', icon('library'), h('p', 'Nothing matches.')));
  }

  function pickLesson(e, lineIdx = 0) {
    st.pick = { type: 'lesson', id: e.id };
    for (const c of results.querySelectorAll('.lib-card')) c.classList.toggle('on', c.dataset.id === e.id);
    const lines = [{ title: 'Main line', kind: 'main', moves: e.main }, ...e.lines];
    const showLine = (i) => {
      const l = lines[i];
      const parsed = parseLine(l.moves);
      player.load({ start: Board.start(), moves: parsed.ucis, notes: parsed.notes, arrows: parsed.arrows, marks: parsed.marks, orientation: e.side, at: Math.min(parsed.ucis.length, l.kind === 'main' ? keyPly(e) : firstDiff(lines[0].moves, l.moves) + 1) });
      for (const [k, b] of [...lineTabs.children].entries()) b.classList.toggle('on', k === i);
    };
    const lineTabs = h('div.tabs.small-tabs', lines.map((l, i) => h('button', { onclick: () => showLine(i) }, KIND[l.kind] ? h('span.chip' + (KIND[l.kind].chip ? '.' + KIND[l.kind].chip : ''), KIND[l.kind].label) : null, i ? l.title.replace(/^Watch out: /, '') : '')));
    clear(detail);
    put(detail,
      lineTabs,
      h('div.row', { style: { gap: '8px' } }, h('h2', { style: { margin: 0 } }, e.name), h('span.chip', e.eco), h('div.spacer'), e.gambit ? h('span.chip.accent', 'Gambit') : null, h('span.chip', e.level)),
      h('p', { style: { margin: 0 } }, e.about),
      e.ideas.length ? h('div', h('b.small', 'Key ideas'), h('ul.ideas', e.ideas.map((x) => h('li', x)))) : null,
      popularityRow(keyBoard(e)),
      h('div.row.wrap', { style: { gap: '8px' } },
        h('button.btn.primary', { onclick: () => addLesson(e) }, icon('plus'), 'Add to my openings'),
        h('button.btn', { onclick: () => addLesson(e, 'train') }, icon('train'), 'Add and learn it'),
        h('a.btn.ghost', { href: `#/traps?moves=${encodeURIComponent(parseLine(e.main).ucis.slice(0, keyPly(e)).join(' '))}&side=${e.side}` }, icon('trap'), 'Find more traps')));
    showLine(lineIdx);
  }

  async function addLesson(e, then) {
    const op = lessonOpening(e);
    await repo.save(op);
    toast(`"${op.name}" added to your openings`, 'good');
    location.hash = then === 'train' ? `#/train/${op.id}?mode=learn` : `#/edit/${op.id}`;
  }

  // ------------------------------------------------------------------ named openings
  function namedRows() {
    if (!named) named = allOpenings().map((e) => ({ ...e, plies: e.moves.split(' ').length }));
    if (human.tree && !namedCounted) { for (const e of named) e.games = gamesAt(boardOfEntry(e)); namedCounted = true; }
    let rows = named;
    if (st.eco !== 'all') rows = rows.filter((e) => e.eco[0] === st.eco);
    if (st.q) {
      const words = st.q.split(/\s+/);
      rows = rows.filter((e) => { const hay = (e.eco + ' ' + e.name).toLowerCase(); return words.every((w) => hay.includes(w)); });
    }
    if (st.sort === 'popular') rows = [...rows].sort((a, b) => (b.games || 0) - (a.games || 0) || a.plies - b.plies);
    else if (st.sort === 'name') rows = [...rows].sort((a, b) => a.name.localeCompare(b.name));
    else if (st.sort === 'short') rows = [...rows].sort((a, b) => a.plies - b.plies || a.name.localeCompare(b.name));
    return rows;
  }
  let shown = 150;
  function drawNamed() {
    const rows = namedRows();
    const list = h('div.list.named-list');
    for (const e of rows.slice(0, shown)) {
      const sans = sanLine(Board.start(), movesOf(e), 0);
      list.append(h('div.item' + (st.pick?.idx === e.idx ? '.on' : ''), { onclick: (ev) => { for (const x of list.children) x.classList.remove('on'); ev.currentTarget.classList.add('on'); pickNamed(e); } },
        h('span.chip.eco', e.eco),
        h('div.grow.col', { style: { gap: '2px', minWidth: 0 } }, h('b.ellipsis', e.name), h('span.small.dim.ellipsis.mono', sans)),
        h('span.small.dim.nowrap', { title: 'Games in the bundled Lichess sample that reached this position' }, !namedCounted ? '' : e.games ? fmtN(e.games) + ' games' : 'rare')));
    }
    results.append(h('div.small.dim', { style: { margin: '0 0 6px' } }, plural(rows.length, 'opening')), list);
    if (rows.length > shown) results.append(h('div.center', { style: { marginTop: '10px' } }, h('button.btn', { onclick: () => { shown += 300; draw(); } }, `Show more (${fmtN(rows.length - shown)} left)`)));
  }

  function pickNamed(e) {
    st.pick = { type: 'named', idx: e.idx };
    const ucis = e.moves.split(' ');
    const side = local.get('libNamedSide', 'white');
    const notes = {};
    const b = Board.start();
    ucis.forEach((u, i) => { const m = b.parseUci(u); if (!m) return; b.make(m); const n = nameAt(b); if (n && i < ucis.length - 1) notes[i + 1] = `${n.eco} ${n.name}`; });
    notes[ucis.length] = `${e.eco} ${e.name}`;
    player.load({ start: Board.start(), moves: ucis, notes, orientation: side, at: ucis.length });
    clear(detail);
    let pickSide = side;
    detail.append(
      h('div.row', { style: { gap: '8px' } }, h('span.chip', e.eco), h('h2', { style: { margin: 0 } }, e.name)),
      h('div.small.mono', sanLine(Board.start(), movesOf(e), 0)),
      popularityRow(boardOfEntry(e)),
      h('div.row.wrap', { style: { gap: '8px' } },
        h('span.small.muted', 'I play'), segmented([['white', '♔ White'], ['black', '♚ Black']], side, (v) => { pickSide = v; local.set('libNamedSide', v); player.view.setOrientation(v); })),
      h('div.row.wrap', { style: { gap: '8px' } },
        h('button.btn.primary', { onclick: () => addNamed(e, pickSide) }, icon('plus'), 'Add to my openings'),
        h('a.btn', { href: `#/traps?moves=${encodeURIComponent(e.moves)}&side=${pickSide}`, onclick: (ev) => { ev.currentTarget.href = `#/traps?moves=${encodeURIComponent(e.moves)}&side=${pickSide}`; } }, icon('trap'), 'Find traps here'),
        h('a.btn', { href: `#/forge?moves=${encodeURIComponent(e.moves)}&side=${pickSide}`, onclick: (ev) => { ev.currentTarget.href = `#/forge?moves=${encodeURIComponent(e.moves)}&side=${pickSide}`; } }, icon('forge'), 'Forge a gambit here')));
  }

  async function addNamed(e, side) {
    const op = new Opening({ name: e.name, side, tags: [e.eco], source: 'lichess-openings' });
    op.cursor = op.addLine('r', e.moves.split(' ')) || 'r';
    await repo.save(op);
    toast(`"${op.name}" added`, 'good');
    location.hash = `#/edit/${op.id}`;
  }

  function popularityRow(b) {
    const band = Math.round(settings.band);
    const row = h('div.pop-row');
    const e = human.tree?.get(b.key());
    if (!human.tree) { row.append(h('span.small.dim', 'Real-game data is still loading…')); ready.human.then(() => row.replaceWith(popularityRow(b))); return row; }
    if (!e) { row.append(h('span.small.dim', 'Not reached in the bundled real games: a rare surprise weapon.')); return row; }
    const total = e.n.reduce((a, c) => a + c, 0);
    const d = human.distribution(b, { band });
    row.append(
      h('div.stat-mini', h('b', fmtN(total)), h('span', 'real games reached this')),
      h('div.stat-mini', h('b', d.moves[0] ? b.san(d.moves[0].move) : '–'), h('span', `most common reply at ${BANDS[band].short}`)),
      h('div.stat-mini', h('b', d.moves[0] ? pct(d.moves[0].p) : '–'), h('span', 'play it')));
    return row;
  }

  function draw() { clear(results); if (st.tab === 'lessons') drawLessons(); else drawNamed(); }

  drawTabs(); drawFilters(); draw();
  if (!human.tree) ready.human.then(() => { if (st.tab === 'named' && page.isConnected) draw(); });
  if (st.tab === 'lessons' && all.length) pickLesson(all.find((e) => e.id === params.id) || all[0]);
  else if (st.tab === 'named') { const first = namedRows()[0]; if (first) pickNamed(first); }
  return { destroy() { player.destroy(); }, onKey(e) { if (e.key === 'ArrowRight') player.go(player.ply + 1); else if (e.key === 'ArrowLeft') player.go(player.ply - 1); } };
}

// ------------------------------------------------------------------ helpers

const movesOf = (e) => { const b = Board.start(); const out = []; for (const u of e.moves.split(' ')) { const m = b.parseUci(u); if (!m) break; out.push(m); b.make(m); } return out; };
const gamesAt = (b) => { const e = human.tree?.get(b.key()); return e ? e.n.reduce((a, c) => a + c, 0) : 0; };

const parsedCache = new Map();
/** UCI moves, notes, marks and arrows of a movetext with {notes}. */
function parseLine(movetext) {
  if (parsedCache.has(movetext)) return parsedCache.get(movetext);
  const out = { ucis: [], notes: {}, arrows: {}, marks: {} };
  const b = Board.start();
  const re = /\{([^}]*)\}|(\d+\.(?:\.\.)?)|([^\s{}]+)/g;
  let m, prev = 0;
  while ((m = re.exec(movetext))) {
    if (m[1] !== undefined) { if (out.ucis.length) out.notes[out.ucis.length] = m[1].trim(); continue; }
    if (m[2]) continue;
    const tok = m[3].replace(/^\d+\.(\.\.)?/, '');
    if (!tok) continue;
    const bang = /(\?\?|\?!|!!|!\?|\?|!)$/.exec(tok);
    const mv = b.parseSan(tok.replace(/[?!]+$/, ''));
    if (!mv) break;
    const k = out.ucis.length + 1;
    if (bang) out.marks[k] = { '??': 'blunder', '?': 'mistake', '!!': 'brilliant', '!': 'great' }[bang[1]] || '';
    const d = describe(b, mv, prev);
    if (d.arrows?.length) out.arrows[k] = d.arrows.slice(0, 2);
    out.ucis.push(uciOfBoard(b, mv));
    b.make(mv);
    prev = mv;
  }
  parsedCache.set(movetext, out);
  return out;
}
function uciOfBoard(b, m) { const f = m & 63, t = (m >> 6) & 63, p = (m >> 12) & 7; const sq = (s) => 'abcdefgh'[s & 7] + ((s >> 3) + 1); return sq(f) + sq(t) + (p ? ' pnbrqk'[p] : ''); }

/**
 * How many plies of a lesson's main line make its "signature" position: the
 * gambit move for gambits, else the deepest position that has a name.
 */
function keyPly(e) {
  const { ucis, notes } = parseLine(e.main);
  if (e.gambit) for (let k = 1; k <= ucis.length; k++) if (notes[k] && /gambit|offers|sacrific/i.test(notes[k]) && (k % 2 === 1) === (e.side === 'white')) return k;
  const b = Board.start();
  let best = Math.min(ucis.length, 6);
  ucis.forEach((u, i) => { const m = b.parseUci(u); if (!m) return; b.make(m); if (nameAt(b) && i < 16) best = i + 1; });
  return best;
}
function keyBoard(e) {
  const { ucis } = parseLine(e.main);
  const b = Board.start();
  for (const u of ucis.slice(0, keyPly(e))) { const m = b.parseUci(u); if (!m) break; b.make(m); }
  return b;
}
function firstDiff(a, b) {
  const x = parseLine(a).ucis, y = parseLine(b).ucis;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return Math.max(0, i);
}

/** A lesson as an Opening: main line plus every extra line grafted in, with notes and tags. */
export function lessonOpening(e) {
  const op = parsePgn(e.main, { side: e.side })[0];
  op.name = e.name;
  op.about = [e.about, ...e.ideas.map((x) => '• ' + x)].join('\n');
  op.mnemonic = e.tagline;
  op.tags = [e.eco, e.gambit ? 'gambit' : null, e.level.toLowerCase()].filter(Boolean);
  op.source = 'library:' + e.id;
  delete op.warnings; delete op.headers;
  for (const l of e.lines) {
    const lop = parsePgn(l.moves, { side: e.side })[0];
    if (!lop) continue;
    const ucis = lop.ucis(lop.lineEnd('r'));
    let id = 'r', dev = -1;
    for (let i = 0; i < ucis.length; i++) {
      const ch = op.children(id).find((c) => c.uci === ucis[i]);
      if (!ch) { dev = i; break; }
      id = ch.id;
    }
    graft(op, 'r', lop, 'r');
    if (dev < 0) continue;
    const ids = [];
    let nid = 'r';
    for (const u of ucis) { const c = op.children(nid).find((x) => x.uci === u); if (!c) break; nid = c.id; ids.push(nid); }
    const n = op.node(ids[dev]);
    if (!n) continue;
    n.comment = n.comment ? `${l.title}. ${n.comment}` : l.title;
    // the move marked ? or ?? in the line: the opponent's (a trap for you) or yours (a pitfall to avoid)
    const bad = (mine) => ids.slice(dev).map((x) => op.node(x)).find((x) => x.nags?.some((g) => g === 2 || g === 4 || g === 6) && op.isMine(x.id) === mine);
    if (l.kind === 'trap') { const t = bad(false) || n; if (!t.tags.includes('trap')) t.tags.push('trap'); }
    if (l.kind === 'pitfall') { const t = bad(true); if (t && !t.tags.includes('skip')) t.tags.push('skip'); }
  }
  op.cursor = 'r';
  return op;
}
