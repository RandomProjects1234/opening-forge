// Home: your openings, what is due, and quick ways to start something new.
import { h, clear, toast, modal, confirmBox, pickFile, fmtN, timeAgo, debounce, plural } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { miniBoard } from '../ui/board.js';
import { repo } from '../rep/repo.js';
import { Opening, OPENING_COLORS } from '../rep/repertoire.js';
import { parsePgn, mergeOpenings, lineText } from '../rep/pgn.js';
import { summary, streakDays } from '../train/srs.js';
import { searchOpenings, nameForBoards } from '../rep/openings.js';
import { Board, START_FEN } from '../core/board.js';
import { settings } from '../settings.js';
import { local } from '../store.js';

export async function render(view) {
  const page = h('div.page');
  view.append(page);
  const state = { q: '', side: local.get('homeSide', 'all'), sort: local.get('homeSort', 'recent') };

  const hero = h('div.hero',
    h('div.grow',
      h('h1', 'Build openings that win games'),
      h('p.muted', { style: { maxWidth: '640px', fontSize: '15px' } }, 'Make your own repertoire, see what real players at your level actually play, find the traps they fall into, and drill it with spaced repetition until it sticks.'),
      h('div.cta',
        h('button.btn.primary.big', { onclick: () => newOpeningDialog() }, icon('plus'), 'New opening'),
        h('button.btn.big', { onclick: () => importDialog() }, icon('upload'), 'Import PGN'),
        h('a.btn.big', { href: '#/traps' }, icon('trap'), 'Find traps'),
        h('a.btn.big', { href: '#/forge' }, icon('forge'), 'Forge a gambit'))),
    h('div.hero-stats', { id: 'hero-stats' }));
  page.append(hero);

  const dueBox = h('div', { id: 'due-box' });
  page.append(dueBox);

  const toolbar = h('div.row.wrap', { style: { margin: '26px 0 14px' } },
    h('h2', { style: { margin: 0 } }, 'My openings'),
    h('div.spacer'),
    h('input', { type: 'search', placeholder: 'Search name, tag or move…', style: { width: '240px' }, oninput: (e) => { state.q = e.target.value.toLowerCase(); draw(); } }),
    segmented([['all', 'All'], ['white', 'White'], ['black', 'Black']], state.side, (v) => { state.side = v; local.set('homeSide', v); draw(); }),
    h('select', { style: { width: '150px' }, onchange: (e) => { state.sort = e.target.value; local.set('homeSort', state.sort); draw(); } },
      [['recent', 'Recently edited'], ['name', 'Name'], ['due', 'Most due'], ['size', 'Biggest']].map(([v, l]) => h('option', { value: v, selected: state.sort === v }, l))));
  const grid = h('div.grid.auto.op-grid');
  page.append(toolbar, grid);

  let list = [], sums = new Map(), alive = true, gen = 0;
  const cardCache = new Map();
  /** Reload openings and training summaries (slow part), then redraw. */
  async function refresh() {
    const g = ++gen;
    const fresh = await repo.list();
    const s = new Map(await Promise.all(fresh.map(async (op) => [op.id, await summary(op)])));
    if (!alive || g !== gen) return;
    list = fresh; sums = s;
    draw();
    drawStats(list);
  }
  const refreshSoon = debounce(() => refresh(), 120);
  /** Filter, sort and lay out the cards (fast: no storage reads). */
  function draw() {
    let rows = list.filter((op) => state.side === 'all' || op.side === state.side);
    if (state.q) rows = rows.filter((op) => haystack(op).includes(state.q));
    if (state.sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
    else if (state.sort === 'due') rows.sort((a, b) => sums.get(b.id).due - sums.get(a.id).due);
    else if (state.sort === 'size') rows.sort((a, b) => b.size - a.size);
    clear(grid);
    if (!list.length) {
      grid.append(h('div.empty', { style: { gridColumn: '1 / -1' } }, icon('openings'), h('p', 'No openings yet.'), h('button.btn.primary', { onclick: () => newOpeningDialog() }, icon('plus'), 'Create your first opening')));
    }
    else if (!rows.length) grid.append(h('div.empty', { style: { gridColumn: '1 / -1' } }, icon('search'), h('p', 'No opening matches that search.')));
    for (const op of rows) grid.append(cardFor(op));
    if (list.length) grid.append(h('button.op-card.add-card', { onclick: () => newOpeningDialog() }, icon('plus'), h('b', 'New opening')));
  }
  // what the search box looks through: name, tags, main-line moves and the named opening it reaches
  const hayCache = new Map();
  function haystack(op) {
    const hit = hayCache.get(op.id);
    if (hit && hit.u === op.updated) return hit.s;
    const end = op.lineEnd('r');
    const named = nameForBoards([op.boardAt('r'), ...op.path(end).map((id) => op.boardAt(id))]);
    const s = [op.name, op.tags.join(' '), lineText(op, end), named ? `${named.eco} ${named.name}` : ''].join(' ').toLowerCase();
    if (named) hayCache.set(op.id, { u: op.updated, s }); // retry later if the names were not loaded yet
    return s;
  }
  function cardFor(op) {
    const s = sums.get(op.id);
    const key = [op.updated, op.starred, op.name, op.color, op.side, s.total, s.due, s.fresh, s.learned].join('|');
    const hit = cardCache.get(op.id);
    if (hit && hit.key === key) return hit.el;
    const el = card(op, s);
    cardCache.set(op.id, { key, el });
    return el;
  }

  async function drawStats(list) {
    const totalDue = [...sums.values()].reduce((a, s) => a + s.due, 0);
    const learned = [...sums.values()].reduce((a, s) => a + s.learned, 0);
    const total = [...sums.values()].reduce((a, s) => a + s.total, 0);
    const streak = await streakDays();
    const st = document.getElementById('hero-stats');
    if (!st) return;
    clear(st);
    st.append(
      stat(list.length, 'openings'),
      stat(totalDue, 'moves due', totalDue ? 'warn' : ''),
      stat(`${learned}/${total}`, 'moves learned'),
      stat(streak, 'day streak', streak ? 'good' : ''));
    clear(dueBox);
    const dueOps = list.filter((op) => sums.get(op.id).due > 0);
    if (dueOps.length) {
      dueBox.append(h('div.due-strip', h('b', icon('train'), `Ready to review`),
        dueOps.map((op) => h('a.chip.accent', { href: `#/train/${op.id}?mode=review` }, op.name, h('span.n', String(sums.get(op.id).due)))),
        h('a.btn.primary.small', { href: '#/train/all' }, 'Review all')));
    }
  }

  function card(op, s) {
    const end = op.lineEnd(op.trunk().slice(-1)[0] || 'r');
    const trunkEnd = op.trunk().slice(-1)[0] || op.mainline().slice(0, 6).slice(-1)[0] || 'r';
    const b = op.boardAt(trunkEnd);
    const last = trunkEnd !== 'r' ? op.node(trunkEnd).uci : null;
    const el = h('div.op-card', { style: { '--op-color': op.color }, onclick: () => { location.hash = `#/edit/${op.id}`; } },
      h('div.stripe'),
      h('div.thumb', miniBoard(b.fen(), op.side, last), h('span.chip.side-badge' + (op.side === 'white' ? '.white' : '.black'), op.side === 'white' ? '♔ White' : '♚ Black')),
      h('div.meta',
        h('div.row', h('b.grow', op.name), h('button.icon-btn.star' + (op.starred ? '.on' : ''), { title: op.starred ? 'Unpin' : 'Pin to top', onclick: (e) => { e.stopPropagation(); op.starred = !op.starred; repo.save(op, { touch: false }).catch(() => {}); } }, icon('star'))),
        h('div.line', lineText(op, end).split(' ').slice(0, 14).join(' ') || 'No moves yet'),
        h('div.row.wrap.small', { style: { gap: '6px', marginTop: '4px' } },
          h('span.chip', plural(s.total, 'card')),
          s.due ? h('span.chip.warn', `${s.due} due`) : null,
          s.fresh ? h('span.chip', `${s.fresh} new`) : null,
          s.total && !s.fresh && !s.due ? h('span.chip.good', 'up to date') : null,
          op.tags.slice(0, 3).map((t) => h('span.chip.accent', t)),
          h('span.dim.small.when', { title: 'Edited ' + new Date(op.updated).toLocaleString() }, timeAgo(op.updated))),
        h('div.progress', h('i', { style: { width: (s.total ? (s.learned / s.total) * 100 : 0) + '%' } })),
        h('div.row.card-actions', { onclick: (e) => e.stopPropagation() },
          h('a.btn.small', { href: `#/edit/${op.id}` }, icon('edit'), 'Edit'),
          h('a.btn.small', { href: `#/train/${op.id}` }, icon('train'), 'Train'),
          h('a.btn.small.ghost', { href: `#/traps/${op.id}`, title: 'Trap Lab' }, icon('trap')),
          h('div.spacer'),
          h('button.icon-btn', { title: 'More', onclick: (e) => moreMenu(e, op) }, icon('menu')))));
    return el;
  }

  async function moreMenu(e, op) {
    const { contextMenu } = await import('../ui/menu.js');
    contextMenu(e, [
      { label: 'Duplicate', icon: 'copy', run: async () => { const c = op.clone(); c.name = op.name + ' (copy)'; await repo.save(c); toast('Duplicated'); } },
      { label: 'Export PGN', icon: 'download', run: async () => (await import('../rep/export.js')).exportPgn(op) },
      { label: 'Delete', icon: 'trash', danger: true, run: async () => { if (await confirmBox('Delete opening?', `"${op.name}" and its training progress will be deleted. This cannot be undone.`, 'Delete', true)) { await repo.remove(op.id); toast('Deleted'); } } },
    ]);
  }

  const off = repo.on(refreshSoon);
  await refresh();
  return { destroy() { alive = false; off(); } };
}

export const safeName = (s) => String(s || 'opening').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'opening';

function stat(v, label, kind = '') { return h('div.stat' + (kind ? '.' + kind : ''), h('b', String(v)), h('span', label)); }

export function segmented(opts, value, onChange) {
  const g = h('div.btn-group');
  for (const [v, l] of opts) {
    g.append(h('button' + (v === value ? '.on' : ''), { onclick: () => { for (const b of g.children) b.classList.remove('on'); g.children[opts.findIndex((o) => o[0] === v)].classList.add('on'); onChange(v); } }, l));
  }
  return g;
}

/** "New opening" dialog: name, side, and where to start (empty, moves, a named opening, or a FEN). */
export function newOpeningDialog(preset = {}) {
  return modal((box, close) => {
    let side = preset.side || 'white';
    let mode = preset.moves ? 'moves' : 'empty';
    let picked = null;
    const name = h('input', { type: 'text', value: preset.name || '', placeholder: 'e.g. My Vienna Gambit', autofocus: true, onkeydown: (e) => { if (e.key === 'Enter') create(); } });
    const movesIn = h('textarea', { rows: 3, placeholder: '1.e4 e5 2.Nc3 Nf6 3.f4 (SAN or UCI, numbers optional)' }, preset.moves || '');
    const fenIn = h('input', { type: 'text', placeholder: START_FEN });
    const search = h('input', { type: 'search', placeholder: 'Search 3,865 named openings… e.g. "Stafford" or "C44"' });
    const results = h('div.list.pick-list');
    const err = h('div.small', { style: { color: 'var(--bad)', minHeight: '18px' } });
    const panes = {
      empty: h('p.small.muted', 'Start from the normal starting position with no moves yet.'),
      moves: h('label.field', 'Moves to start with', movesIn),
      named: h('div.col', search, results),
      fen: h('label.field', 'Start position (FEN)', fenIn, h('span.hint', 'For openings that start from a set-up position.')),
    };
    const paneBox = h('div', { style: { minHeight: '120px' } });
    const showPane = () => { clear(paneBox); paneBox.append(panes[mode]); };
    search.addEventListener('input', () => {
      clear(results);
      const q = search.value.trim();
      if (q.length < 2) return;
      for (const e of searchOpenings(q, 40)) {
        const it = h('div.item', h('span.chip', e.eco), h('span.grow', e.name), h('span.dim.small', e.moves.split(' ').length + ' plies'));
        it.onclick = () => { picked = e; for (const x of results.children) x.classList.remove('on'); it.classList.add('on'); if (!name.value) name.value = e.name; };
        results.append(it);
      }
    });
    showPane();
    box.append(
      h('h2', 'New opening'),
      h('div.col',
        h('label.field', 'Name', name),
        h('div.row', h('span.small.muted', { style: { width: '70px' } }, 'I play'), segmented([['white', '♔ White'], ['black', '♚ Black']], side, (v) => { side = v; })),
        h('div.row', h('span.small.muted', { style: { width: '70px' } }, 'Start'), segmented([['empty', 'Empty'], ['moves', 'Moves'], ['named', 'Named opening'], ['fen', 'FEN']], mode, (v) => { mode = v; showPane(); })),
        paneBox, err),
      h('div.actions', h('button.btn.ghost', { onclick: () => close(null) }, 'Cancel'), h('button.btn.primary', { onclick: create }, 'Create')));

    async function create() {
      let startFen = START_FEN;
      if (mode === 'fen' && fenIn.value.trim()) {
        try { startFen = Board.fromFen(fenIn.value.trim()).fen(); } catch (e) { err.textContent = e.message; return; }
      }
      const op = new Opening({ name: name.value.trim() || (picked ? picked.name : 'My opening'), side, startFen, color: OPENING_COLORS[Math.floor(Math.random() * OPENING_COLORS.length)] });
      let id = 'r';
      if (mode === 'moves' && movesIn.value.trim()) {
        const parsed = parsePgn(movesIn.value, {})[0];
        if (!parsed || parsed.warnings?.length) { err.textContent = parsed?.warnings?.[0] || 'Could not read those moves.'; return; }
        const ucis = parsed.ucis(parsed.lineEnd('r'));
        id = op.addLine('r', ucis) || 'r';
      } else if (mode === 'named') {
        if (!picked) { err.textContent = 'Pick an opening from the list.'; return; }
        id = op.addLine('r', picked.moves.split(' ')) || 'r';
        op.tags = [picked.eco];
      }
      op.cursor = id;
      await repo.save(op);
      close(op);
      location.hash = `#/edit/${op.id}`;
    }
  }, { wide: true });
}

/** Import PGN from a file, pasted text or a Lichess study link. */
export function importDialog() {
  return modal((box, close) => {
    let side = 'auto', how = 'merge';
    const ta = h('textarea', { rows: 9, placeholder: 'Paste PGN here (one game or many, with variations and comments)…' });
    const url = h('input', { type: 'url', placeholder: 'https://lichess.org/study/abcd1234' });
    const nameIn = h('input', { type: 'text', placeholder: 'Name (optional)' });
    const info = h('div.small.muted', { style: { minHeight: '18px' } });
    box.append(
      h('h2', 'Import PGN'),
      h('div.col',
        h('div.row', h('button.btn', { onclick: async () => { const files = await pickFile('.pgn,.txt', true); let t = ''; for (const f of files) t += (await f.text()) + '\n\n'; ta.value = t.trim(); if (files[0] && !nameIn.value) nameIn.value = files[0].name.replace(/\.(pgn|txt)$/i, ''); count(); } }, icon('upload'), 'Choose .pgn files'), h('span.small.muted', 'or paste below')),
        ta,
        h('label.field', 'Or a Lichess study link', url),
        h('div.row.wrap', h('span.small.muted', 'I play'), segmented([['auto', 'From file'], ['white', 'White'], ['black', 'Black']], side, (v) => { side = v; })),
        h('div.row.wrap', h('span.small.muted', 'Games'), segmented([['merge', 'Merge into one opening'], ['split', 'One opening per game']], how, (v) => { how = v; })),
        nameIn, info),
      h('div.actions', h('button.btn.ghost', { onclick: () => close() }, 'Cancel'), h('button.btn.primary', { onclick: go }, 'Import')));
    const count = () => { const n = (ta.value.match(/^\s*\[Event /gm) || []).length; info.textContent = ta.value.trim() ? `${Math.max(1, n)} game${n === 1 ? '' : 's'} found` : ''; };
    ta.addEventListener('input', count);
    async function go() {
      let text = ta.value;
      if (!text.trim() && url.value.trim()) {
        const m = /lichess\.org\/study\/([A-Za-z0-9]{8})/.exec(url.value);
        if (!m) { info.textContent = 'That does not look like a Lichess study link.'; return; }
        info.textContent = 'Downloading study…';
        try {
          const r = await fetch(`https://lichess.org/api/study/${m[1]}.pgn?comments=true&variations=true&clocks=false`);
          if (!r.ok) throw new Error('Lichess answered ' + r.status + (r.status === 404 ? ' (is the study public?)' : ''));
          text = await r.text();
        } catch (e) { info.textContent = e.message; return; }
      }
      if (!text.trim()) { info.textContent = 'Nothing to import yet.'; return; }
      let ops = parsePgn(text, side === 'auto' ? {} : { side });
      if (!ops.length) { info.textContent = 'No games found.'; return; }
      const warnings = ops.flatMap((o) => o.warnings || []);
      const withMoves = ops.filter((o) => o.size);
      if (!withMoves.length) { info.textContent = warnings[0] || 'Those games have no moves.'; return; }
      ops = withMoves;
      let saved = [];
      if (how === 'merge' && ops.length > 1) {
        // only games from the same start position can share a tree
        const groups = new Map();
        for (const o of ops) { if (!groups.has(o.startFen)) groups.set(o.startFen, []); groups.get(o.startFen).push(o); }
        const base = nameIn.value.trim() || ops[0].name.split(':')[0];
        saved = [...groups.values()].map((g, i) => mergeOpenings(g, !i ? base : g.length === 1 ? g[0].name : `${base} (${i + 1})`));
      } else saved = ops;
      for (const op of saved) {
        if (nameIn.value.trim() && saved.length === 1) op.name = nameIn.value.trim().slice(0, 120);
        delete op.warnings; delete op.headers;
        await repo.save(op);
      }
      close(saved);
      toast(`Imported ${saved.length} opening${saved.length === 1 ? '' : 's'}${warnings.length ? ` (${warnings.length} illegal move${warnings.length === 1 ? '' : 's'} skipped)` : ''}`, warnings.length ? '' : 'good');
      location.hash = saved.length === 1 ? `#/edit/${saved[0].id}` : '#/';
      if (saved.length !== 1) dispatchEvent(new HashChangeEvent('hashchange'));
    }
  }, { wide: true });
}

export { fmtN, settings };
