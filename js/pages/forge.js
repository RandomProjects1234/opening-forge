// Gambit Forge: invent gambits. Real players' moves lead to the position,
// Stockfish checks the sacrifice, and the trap finder looks for the mistakes
// people at your level really make after it.
import { h, clear, toast, fmtN, pct, debounce, put } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { createLinePlayer } from '../ui/lineplayer.js';
import { repo } from '../rep/repo.js';
import { parsePgn, sanLine } from '../rep/pgn.js';
import { searchOpenings } from '../rep/openings.js';
import { forgeGambits, gambitToOpening, STYLES, OFFERS } from '../analysis/forge.js';
import { trapShow, trapLine } from '../analysis/traps.js';
import { fmtScore } from '../engine/stockfish.js';
import { BANDS } from '../human/human.js';
import { settings, setSetting } from '../settings.js';
import { ready } from '../state.js';
import { Board, START_FEN, plyLabel } from '../core/board.js';
import { segmented } from './home.js';
import { enginePool } from '../engine/engines.js';
import { local } from '../store.js';

const DEFAULTS = { side: 'white', from: 'anywhere', moves: '', named: null, style: 'spicy', offer: 'pawn', maxMove: 6, count: 4, onlyNew: true, needTrap: true, seed: 1 };
let last = null; // results survive moving around the app

export async function render(view, { params }) {
  await ready.openings;
  const page = h('div.page.wide');
  view.append(page);
  const st = { ...DEFAULTS, ...local.get('forge', {}), ...(last?.state || {}) };
  if (params.moves) {
    const b = Board.start(), ms = [];
    for (const u of params.moves.split(/[\s,]+/)) { const m = b.parseMove(u); if (!m) break; ms.push(m); b.make(m); }
    st.from = 'moves'; st.moves = sanLine(Board.start(), ms, 0);
    if (params.side === 'white' || params.side === 'black') st.side = params.side;
  }
  const save = () => { const { named, ...rest } = st; local.set('forge', { ...rest, named: named ? { eco: named.eco, name: named.name, moves: named.moves } : null }); };
  let gambits = last?.gambits || [];
  let selected = null, lineIdx = 0;
  let running = null;

  // ------------------------------------------------------------------ controls
  const fromPane = h('div');
  const startInfo = h('div.small.dim');
  const movesIn = h('textarea', { rows: 2, placeholder: '1.e4 e5 2.Nf3' }, st.moves);
  const redraw = debounce(() => drawStart(), 300);
  movesIn.addEventListener('input', () => { st.moves = movesIn.value; save(); redraw(); });
  const namedIn = h('input', { type: 'search', placeholder: 'Search named openings… e.g. "Italian" or "B20"', value: st.named?.name || '' });
  const namedList = h('div.list.pick-list');
  namedIn.addEventListener('input', () => {
    clear(namedList);
    if (namedIn.value.trim().length < 2) return;
    for (const e of searchOpenings(namedIn.value, 30)) {
      const it = h('div.item', h('span.chip', e.eco), h('span.grow', e.name));
      it.onclick = () => { st.named = e; namedIn.value = e.name; clear(namedList); save(); drawStart(); };
      namedList.append(it);
    }
  });
  function startMoves() {
    if (st.from === 'named' && st.named) return { ucis: st.named.moves.split(' '), label: `${st.named.eco} ${st.named.name}` };
    if (st.from === 'moves' && st.moves.trim()) {
      const g = parsePgn(st.moves)[0];
      if (!g || g.warnings?.length) return { error: g?.warnings?.[0] || 'Could not read the moves' };
      if (g.startFen !== START_FEN) return { error: 'The Gambit Forge starts from the normal starting position.' };
      return { ucis: g.ucis(g.lineEnd('r')), label: st.moves.trim() };
    }
    return { ucis: [], label: 'anywhere: the trunk is built from moves real players choose' };
  }
  function drawFrom() {
    clear(fromPane);
    if (st.from === 'moves') fromPane.append(movesIn);
    else if (st.from === 'named') fromPane.append(namedIn, namedList);
    drawStart();
  }
  function drawStart() {
    const s = startMoves();
    startInfo.textContent = s.error ? s.error : st.from === 'anywhere' ? 'Starting ' + s.label : 'Gambits after ' + s.label;
  }

  const seedIn = h('input', { type: 'number', min: 1, max: 999999, value: st.seed, style: { width: '110px' }, onchange: (e) => { st.seed = Math.max(1, Math.round(+e.target.value) || 1); save(); } });
  const runBtn = h('button.btn.primary.big', { onclick: () => run() }, icon('forge'), 'Forge gambits');
  const prog = h('div.progress.hidden', h('i', { style: { width: '0%' } }));
  const status = h('div.small.dim', { style: { minHeight: '18px' } });
  const toggle = (key, label, hint) => h('label.switch', { title: hint }, h('input', { type: 'checkbox', checked: !!st[key], onchange: (e) => { st[key] = e.target.checked; save(); } }), label);
  const slider = (key, label, min, max, fmt) => {
    const out = h('b', fmt(st[key]));
    return h('label.field', h('div.row', h('span.grow', label), out), h('input', { type: 'range', min, max, step: 1, value: st[key], oninput: (e) => { st[key] = +e.target.value; out.textContent = fmt(st[key]); save(); } }));
  };
  const styleHint = h('span.hint', STYLES[st.style].hint);

  const controls = h('div.card.col', { style: { gap: '12px' } },
    h('div.row.wrap', { style: { gap: '10px' } }, h('span.small.muted', { style: { width: '64px' } }, 'I play'),
      segmented([['white', '♔ White'], ['black', '♚ Black'], ['either', 'Either']], st.side, (v) => { st.side = v; save(); })),
    h('div.row.wrap', { style: { gap: '10px' } }, h('span.small.muted', { style: { width: '64px' } }, 'Start'),
      segmented([['anywhere', 'Anywhere'], ['moves', 'After moves'], ['named', 'Named opening']], st.from, (v) => { st.from = v; save(); drawFrom(); })),
    fromPane, startInfo,
    h('div.grid.c2', { style: { gap: '12px' } },
      h('label.field', 'Style', segmented(Object.entries(STYLES).map(([k, x]) => [k, x.label]), st.style, (v) => { st.style = v; styleHint.textContent = STYLES[v].hint; save(); }), styleHint),
      h('label.field', 'What may be offered', segmented(Object.entries(OFFERS).map(([k, x]) => [k, x.label]), st.offer, (v) => { st.offer = v; save(); })),
      slider('maxMove', 'Gambit by move', 2, 12, (v) => String(v)),
      slider('count', 'How many', 1, 8, (v) => String(v))),
    h('label.field', 'Opponents rated', segmented(BANDS.map((b) => [String(b.id), b.short]), String(Math.round(settings.band)), (v) => setSetting('band', +v)), h('span.hint', 'The trunk follows what these players play, and the traps are the mistakes they make.')),
    h('div.row.wrap', { style: { gap: '18px' } },
      toggle('onlyNew', 'Only new ideas', 'Skip positions that are already in the 3,865 named openings'),
      toggle('needTrap', 'Must have a trap', 'Prefer gambits where real players often go wrong')),
    h('div.row.wrap', { style: { gap: '10px' } }, h('span.small.muted', 'Seed'), seedIn,
      h('button.btn.small', { title: 'New random seed', onclick: () => { st.seed = 1 + Math.floor(Math.random() * 99999); seedIn.value = st.seed; save(); } }, icon('dice'), 'Roll'),
      h('span.small.dim', 'Same seed and settings = same gambits.')),
    h('div.row', { style: { gap: '10px' } }, runBtn, h('div.grow', prog)), status);

  const results = h('div.trap-results.col', { style: { gap: '10px', marginTop: '16px' } });
  const player = createLinePlayer({ orientation: 'white' });
  const lineTabs = h('div.tabs.small-tabs');
  const detail = h('div.col', { style: { gap: '10px' } });
  const preview = h('div.card.lab-preview.col', { style: { gap: '10px' } }, lineTabs, player.el, detail);

  page.append(
    h('div.page-head', h('div.grow', h('h1', 'Gambit Forge'), h('div.sub', 'Invent gambits nobody has prepared against. Real players\' moves lead to the position, Stockfish checks the sacrifice, and the trap finder looks for the mistakes people at your level really make after it.'))),
    h('div.lab-grid', h('div', controls, results), h('div.sticky-col', preview)));

  // ------------------------------------------------------------------ results
  const stars = (n, label, hint) => h('div.star-row', { title: hint }, h('span.small.muted', label), h('span.stars', '★'.repeat(n) + '☆'.repeat(5 - n)));
  function card(g) {
    const trunkText = sanLine(Board.start(), movesOf(g.trunk), 0);
    const el = h('div.trap-card.gambit-card' + (selected === g ? '.on' : ''), { onclick: () => select(g) },
      h('div.trap-meter-col',
        h('div.big-pct', fmtScore(g.evalOffer)),
        h('div.small.dim', g.verdict),
        h('div.col', { style: { gap: '2px', marginTop: '6px' } },
          stars(g.soundness, 'Sound', 'How the engine judges it'),
          stars(g.danger, 'Danger', 'How badly people can go wrong'),
          stars(g.surprise, 'Surprise', 'How rarely anyone has seen it'))),
      h('div.col', { style: { gap: '6px', minWidth: 0 } },
        h('div.row', { style: { gap: '8px' } }, h('b.grow', g.name), h('span.chip' + (g.side === 'white' ? '.side-white' : '.side-black'), g.side === 'white' ? '♔ White' : '♚ Black')),
        h('div.line-text', trunkText ? h('span.setup', trunkText + ' ') : null, h('span.bait', g.offerText + '!?')),
        h('div.small.muted', g.tagline),
        h('div.row.wrap', { style: { gap: '6px' } },
          h('span.chip.accent', 'Offers ' + g.offered),
          h('span.chip' + (g.takeRate >= 0.5 ? '.warn' : ''), `${pct(g.takeRate)} take it`),
          g.acceptIsMistake ? h('span.chip.bad', 'Taking is a mistake') : null,
          h('span.chip' + (g.games ? '' : '.good'), g.games ? `${fmtN(g.games)} real games` : 'Never seen in 4.8M games'),
          g.traps.length ? h('span.chip.trap-chip', `${g.traps.length} trap${g.traps.length === 1 ? '' : 's'}`) : null,
          g.knownAs ? h('span.chip', 'Known: ' + g.knownAs) : null),
        h('div.row', { style: { gap: '6px' }, onclick: (e) => e.stopPropagation() },
          h('button.btn.small.primary', { onclick: () => addToOpenings(g) }, icon('plus'), 'Add to my openings'),
          h('a.btn.small', { href: `#/traps?moves=${encodeURIComponent([...g.trunk, g.offerUci].join(' '))}&side=${g.side}` }, icon('trap'), 'More traps'))));
    return el;
  }
  function drawResults() {
    clear(results);
    if (!gambits.length) {
      results.append(h('div.card.empty', icon('forge'), h('p', running ? 'Forging… the first gambit usually shows up within a minute.' : 'Pick your settings and press Forge gambits.'), h('p.small.dim', 'Every gambit is checked by Stockfish 19 on your computer. A run takes a minute or two.')));
      return;
    }
    for (const g of gambits) results.append(card(g));
  }

  function select(g, idx = 0) {
    selected = g;
    lineIdx = idx;
    for (const c of results.children) c.classList.toggle('on', c === results.children[gambits.indexOf(g)]);
    const tabsList = [
      ...g.lines.map((l) => ({ label: l.kind === 'main' ? (g.acceptIsMistake ? 'Best play' : 'Accepted') : l.kind === 'declined' ? 'Declined' : 'Taking loses', kind: l.kind, show: () => showLine(l, g) })),
      ...g.traps.map((t, i) => ({ label: `Trap ${i + 1}: ${baitLabel(t)}`, kind: 'trap', show: () => showTrap(t, g) })),
    ];
    clear(lineTabs);
    tabsList.forEach((t, i) => lineTabs.append(h('button' + (i === idx ? '.on' : ''), { onclick: () => { lineIdx = i; for (const [k, b] of [...lineTabs.children].entries()) b.classList.toggle('on', k === i); t.show(); } }, t.kind === 'trap' ? h('span.chip.trap-chip', 'Trap') : null, t.kind === 'trap' && i >= g.lines.length ? t.label.replace(/^Trap \d+: /, '') : t.label)));
    tabsList[idx]?.show();
    clear(detail);
    put(detail,
      h('div.row', { style: { gap: '8px' } }, h('h2', { style: { margin: 0 } }, g.name), h('div.spacer'), g.eco ? h('span.chip', g.eco) : null),
      g.opening ? h('div.small.dim', 'Arises from ' + g.opening) : null,
      h('p', { style: { margin: 0 } }, g.about),
      g.comp.length ? h('div', h('b.small', 'What you get for it'), h('ul.ideas', g.comp.map((x) => h('li', x)))) : null,
      g.plan ? h('div.small.muted', g.plan) : null,
      h('div.pop-row',
        h('div.stat-mini', h('b', fmtScore(g.evalOffer)), h('span', 'engine after the offer')),
        h('div.stat-mini', h('b', pct(g.takeRate)), h('span', `of ${BANDS[Math.round(g.band)]?.short || ''} players take it`)),
        h('div.stat-mini', h('b', g.games ? fmtN(g.games) : '0'), h('span', 'real games reached it'))),
      g.traps.length ? h('div.col', { style: { gap: '6px' } }, h('b.small', 'Traps after the offer'), g.traps.map((t, i) => h('div.pitfall', { style: { cursor: 'pointer' }, onclick: () => select(g, g.lines.length + i) },
        h('b', t.name), h('span.small', ` ${pct(t.fall)} play ${t.baitSan}?`), h('div.small.dim', trapLine(t, Board.fromFen(t.startFen)).map((p) => p.text).join(' '))))) : null,
      h('div.row.wrap', { style: { gap: '8px' } },
        h('button.btn.primary', { onclick: () => addToOpenings(g) }, icon('plus'), 'Add to my openings'),
        h('button.btn', { onclick: () => addToOpenings(g, 'train') }, icon('train'), 'Add and learn it')));
  }
  function showLine(l, g) {
    const notes = { ...l.notes };
    if (l.summary) notes[l.ucis.length] = [notes[l.ucis.length], l.summary].filter(Boolean).join(' ');
    player.load({ start: Board.start(), moves: l.ucis, notes, arrows: l.arrows, marks: l.marks, orientation: g.side, at: Math.min(l.at, l.ucis.length) });
  }
  function showTrap(t, g) {
    const pre = [...g.trunk, g.offerUci];
    const show = trapShow(t, !!t.greed && t.greed.p > (t.defP ?? 0));
    const shift = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [+k + pre.length, v]));
    player.load({ start: Board.start(), moves: [...pre, ...show.moves], notes: shift(show.notes), arrows: shift(show.arrows), marks: shift(show.marks), orientation: g.side, at: pre.length + show.at });
  }

  async function addToOpenings(g, then) {
    const op = gambitToOpening(g);
    await repo.save(op);
    toast(`"${op.name}" added to your openings`, 'good');
    location.hash = then === 'train' ? `#/train/${op.id}?mode=learn` : `#/edit/${op.id}`;
  }

  // ------------------------------------------------------------------ run
  async function run() {
    if (running) { running.stop = true; enginePool().cancelAll(); return; }
    const s = startMoves();
    if (s.error) { toast(s.error, 'bad'); return; }
    const token = { stop: false };
    running = token;
    gambits = [];
    selected = null;
    last = { state: { ...st }, gambits };
    runBtn.replaceChildren(icon('stop'), 'Stop');
    prog.classList.remove('hidden');
    drawResults();
    const t0 = performance.now();
    try {
      const res = await forgeGambits({
        side: st.side, start: s.ucis, style: st.style, offer: st.offer, maxMove: st.maxMove, count: st.count,
        onlyNew: st.onlyNew, needTrap: st.needTrap, seed: st.seed, band: settings.band, depth: 14,
      }, {
        stale: () => token.stop || !page.isConnected,
        onStatus: (t) => { if (running === token) status.textContent = t; },
        onProgress: (p) => { prog.firstChild.style.width = Math.round(p * 100) + '%'; },
        onGambit: (g) => { gambits.push(g); if (page.isConnected) { drawResults(); if (!selected) select(g); } },
      });
      if (running === token) status.textContent = token.stop ? `Stopped. ${gambits.length} gambit${gambits.length === 1 ? '' : 's'} so far.` : `Done in ${Math.round((performance.now() - t0) / 1000)} s: ${res.found} gambit${res.found === 1 ? '' : 's'} from ${res.attempts} tries.${res.found < st.count ? ' Try another seed, a wilder style or a later move for more.' : ''}`;
    } catch (e) {
      if (!e?.cancelled) { console.error(e); status.textContent = 'Something went wrong: ' + (e?.message || e); }
    } finally {
      if (running === token) {
        running = null;
        runBtn.replaceChildren(icon('forge'), 'Forge gambits');
        prog.classList.add('hidden');
        if (!gambits.length) drawResults();
        st.seed = (st.seed % 999999) + 1; seedIn.value = st.seed; save();
      }
    }
  }

  drawFrom();
  drawResults();
  if (gambits.length) select(gambits[0]);
  else player.load({ start: Board.start(), moves: [], orientation: st.side === 'black' ? 'black' : 'white' });
  return {
    destroy() { if (running) { running.stop = true; enginePool().cancelAll(); } player.destroy(); },
    onKey(e) { if (e.key === 'ArrowRight') player.go(player.ply + 1); else if (e.key === 'ArrowLeft') player.go(player.ply - 1); },
  };
}

const movesOf = (ucis) => { const b = Board.start(); const out = []; for (const u of ucis) { const m = b.parseUci(u); if (!m) break; out.push(m); b.make(m); } return out; };

/** "6...Nxe4?": the bait with its move number, so two traps on the same move read differently. */
function baitLabel(t) {
  const b = Board.fromFen(t.startFen);
  return `${plyLabel((b.fullmove - 1) * 2 + b.stm + t.setup.length)}${t.baitSan}?`;
}
