// Trap Lab: find the traps real players at your level fall into, from any of
// your openings, a named opening or a list of moves.
import { h, clear, toast, modal, fmtN, pct, debounce, plural } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { createLinePlayer } from '../ui/lineplayer.js';
import { repo } from '../rep/repo.js';
import { Opening } from '../rep/repertoire.js';
import { parsePgn, lineText, sanLine } from '../rep/pgn.js';
import { searchOpenings } from '../rep/openings.js';
import { scanTraps, addTrapToOpening, trapLine, trapShow, RISK } from '../analysis/traps.js';
import { BANDS, human } from '../human/human.js';
import { settings, setSetting } from '../settings.js';
import { ready } from '../state.js';
import { Board, START_FEN } from '../core/board.js';
import { segmented } from './home.js';
import { enginePool } from '../engine/engines.js';
import { local } from '../store.js';

let last = null; // keep the last scan while moving around the app

export async function render(view, { args, params }) {
  await ready.repo;
  const ops = await repo.list();
  const page = h('div.page.wide');
  view.append(page);
  const st = last?.state || {
    from: args[0] ? 'mine' : ops.length ? 'mine' : 'named', opId: args[0] || ops[0]?.id || null, nodeId: params.node || null,
    named: null, moves: '', side: null,
  };
  if (args[0]) { st.from = 'mine'; st.opId = args[0]; st.nodeId = params.node || null; }
  if (params.moves) {
    // from the Library or the Gambit Forge: UCI moves, shown as SAN
    const bb = Board.start(), ms = [];
    for (const u of params.moves.split(/[\s,]+/)) { const m = bb.parseMove(u); if (!m) break; ms.push(m); bb.make(m); }
    st.from = 'moves'; st.moves = sanLine(Board.start(), ms, 0);
    if (params.side === 'white' || params.side === 'black') st.side = params.side;
  }
  let running = null;
  let traps = last?.traps || [], pitfalls = last?.pitfalls || [];
  let selected = null;

  // ------------------------------------------------------------------ controls
  const opSel = h('select', { onchange: (e) => { st.opId = e.target.value; st.nodeId = null; st.side = null; drawStart(); } },
    ops.map((o) => h('option', { value: o.id, selected: o.id === st.opId }, `${o.name} (${o.side})`)));
  const namedIn = h('input', { type: 'search', placeholder: 'Search named openings… e.g. "Italian" or "B20"', value: st.named?.name || '' });
  const namedList = h('div.list.pick-list');
  namedIn.addEventListener('input', () => {
    clear(namedList);
    if (namedIn.value.trim().length < 2) return;
    for (const e of searchOpenings(namedIn.value, 30)) {
      const it = h('div.item', h('span.chip', e.eco), h('span.grow', e.name));
      it.onclick = () => { st.named = e; namedIn.value = e.name; clear(namedList); drawStart(); };
      namedList.append(it);
    }
  });
  const movesIn = h('textarea', { rows: 2, placeholder: '1.e4 e5 2.Nf3 Nc6 3.Bc4' }, st.moves);
  const redrawSoon = debounce(() => drawStart(), 350);
  movesIn.addEventListener('input', () => { st.moves = movesIn.value; redrawSoon(); });
  const fromPane = h('div');
  const startInfo = h('div.small.dim');
  const sideBox = h('div');
  const bandBox = h('div');
  const runBtn = h('button.btn.primary.big', { onclick: () => run() }, icon('trap'), 'Find traps');
  const prog = h('div.progress.hidden', h('i', { style: { width: '0%' } }));
  const progText = h('div.small.dim');

  const adv = local.get('trapAdv', false);
  const advBox = h('details.adv', { open: adv, ontoggle: (e) => local.set('trapAdv', e.target.open) }, h('summary', 'Fine tuning'),
    h('div.grid.c2', { style: { marginTop: '10px', gap: '12px' } },
      slider('Engine depth', 'trapDepth', 8, 22, 1, (v) => v),
      slider('Look ahead (plies)', 'trapScanPlies', 4, 24, 1, (v) => v),
      slider('Real players fall for it at least', 'trapMinFall', 0.02, 0.3, 0.01, (v) => pct(v)),
      slider('Win chance it throws away', 'trapMinDrop', 0.1, 0.6, 0.01, (v) => pct(v)),
      slider('Longest punishment (plies)', 'trapMaxLen', 3, 15, 1, (v) => v),
      h('label.field', 'Your risk', segmented(Object.entries(RISK).map(([k, r]) => [k, r.label]), settings.trapRisk, (v) => setSetting('trapRisk', v)), h('span.hint', 'Safe: only sound moves for you. Wild: anything that works against humans.'))));

  function slider(label, key, min, max, step, fmt) {
    const out = h('b', String(fmt(settings[key])));
    const inp = h('input', { type: 'range', min, max, step, value: settings[key], oninput: (e) => { const v = +e.target.value; out.textContent = String(fmt(v)); setSetting(key, v); } });
    return h('label.field', h('div.row', h('span.grow', label), out), inp);
  }

  function drawFrom() {
    clear(fromPane);
    if (st.from === 'mine') fromPane.append(ops.length ? opSel : h('p.small.muted', 'No openings yet. Pick a named opening or type moves.'));
    else if (st.from === 'named') fromPane.append(namedIn, namedList);
    else fromPane.append(movesIn);
    drawStart();
  }
  function startPosition() {
    if (st.from === 'mine') {
      const op = ops.find((o) => o.id === st.opId);
      if (!op) return null;
      const node = st.nodeId && op.node(st.nodeId) ? st.nodeId : 'r';
      return { board: op.boardAt(node), op, node, side: st.side || op.side, prefix: op.startFen === START_FEN ? op.ucis(node) : null, label: node === 'r' ? `${op.name}, from the start` : `${op.name}, after ${lineText(op, node)}` };
    }
    if (st.from === 'named') {
      if (!st.named) return null;
      const b = Board.start();
      const prefix = [];
      for (const u of st.named.moves.split(' ')) { const m = b.parseUci(u); if (!m) break; b.make(m); prefix.push(u); }
      return { board: b, side: st.side || 'white', prefix, label: `${st.named.eco} ${st.named.name}`, name: st.named.name };
    }
    const txt = (st.moves || '').trim();
    let b = Board.start(), prefix = [];
    if (txt) {
      const g = parsePgn(txt)[0];
      if (!g || g.warnings?.length) return { error: g?.warnings?.[0] || 'Could not read the moves' };
      const end = g.lineEnd('r');
      b = g.boardAt(end);
      prefix = g.startFen === START_FEN ? g.ucis(end) : null;
    }
    return { board: b, side: st.side || 'white', prefix, label: txt || 'the starting position' };
  }
  function drawStart() {
    const s = startPosition();
    clear(startInfo); clear(sideBox); clear(bandBox);
    if (!s) { startInfo.textContent = 'Choose where to start.'; return; }
    if (s.error) { startInfo.textContent = s.error; return; }
    startInfo.textContent = 'Starting from ' + s.label;
    // until a trap is picked, the preview shows where the search starts
    if (!selected) player.load({ start: s.board, moves: [], orientation: s.side });
    sideBox.append(segmented([['white', '♔ I play White'], ['black', '♚ I play Black']], s.side, (v) => { st.side = v; if (!selected) player.view.setOrientation(v); }));
    bandBox.append(segmented(BANDS.map((b) => [String(b.id), b.short]), String(Math.round(settings.band)), (v) => setSetting('band', +v)));
  }

  const controls = h('div.card.col',
    h('h3', 'Where to look'),
    segmented([['mine', 'My opening'], ['named', 'Named opening'], ['moves', 'Moves']], st.from, (v) => { st.from = v; drawFrom(); }),
    fromPane, startInfo,
    h('div.lbl', 'Side'), sideBox,
    h('div.lbl', 'Opponents rated'), bandBox,
    human.personal ? h('label.switch', h('input', { type: 'checkbox', checked: settings.humanSource === 'personal', onchange: (e) => setSetting('humanSource', e.target.checked ? 'personal' : 'auto') }), `Use the scouted player (${human.personal.name})`) : null,
    advBox,
    h('div.row', runBtn, h('div.grow', prog, progText)));

  // ------------------------------------------------------------------ results + preview
  const player = createLinePlayer({ orientation: 'white' });
  const detail = h('div.trap-detail');
  const results = h('div.col.trap-results');
  const pitBox = h('div');
  page.append(
    h('div.page-head', h('div', h('h1', 'Trap Lab'), h('div.sub', `Traps that real players at your level fall into, found in ${human.tree ? fmtN(human.tree.games) : 'millions of'} Lichess games and checked by Stockfish.`))),
    h('div.lab-grid', h('div.col', controls, h('div.card', h('div.row', h('h3.grow', 'Results'), h('span.chip', { id: 'trap-count' }, '')), results, pitBox)), h('div.col.sticky-col', h('div.card.lab-preview', player.el, detail))));
  drawFrom();
  drawResults();

  async function run() {
    if (running) { running.stop = true; enginePool().cancelAll(); return; }
    const s = startPosition();
    if (!s || s.error) { toast(s?.error || 'Choose where to start'); return; }
    await ready.human;
    const token = running = { stop: false };
    traps = []; pitfalls = []; selected = null;
    drawResults();
    runBtn.replaceChildren(icon('x'), 'Stop');
    prog.classList.remove('hidden');
    const t0 = performance.now();
    const res = await scanTraps({
      start: s.board, side: s.side, op: s.op, band: settings.band, source: settings.humanSource === 'personal' && human.personal ? 'personal' : 'auto',
      maxPositions: 80,
      stale: () => token.stop,
      onTrap: (t) => { if (token !== running) return; t.from = { opId: s.op?.id, node: s.node, prefix: s.prefix, name: s.name }; traps.push(t); traps.sort((a, b) => b.value - a.value); drawResults(); },
      onPitfall: (p) => { if (token !== running) return; pitfalls.push(p); drawPitfalls(); },
      onProgress: ({ done, max, traps: n }) => { if (token !== running) return; prog.firstChild.style.width = Math.min(100, (done / max) * 100) + '%'; progText.textContent = `${plural(done, 'position')} checked · ${plural(n, 'trap')}`; },
    }).catch((e) => { console.warn(e); return null; });
    if (token !== running) return;
    running = null;
    runBtn.replaceChildren(icon('trap'), 'Find traps');
    prog.classList.add('hidden');
    progText.textContent = res ? `Checked ${plural(res.positions, 'position')} in ${Math.round((performance.now() - t0) / 1000)} s: ${plural(traps.length, 'trap')}, ${plural(pitfalls.length, 'pitfall')}.` : 'Stopped.';
    last = { state: { ...st }, traps, pitfalls };
    if (traps.length && !selected) select(traps[0]);
  }

  function drawResults() {
    clear(results);
    const cnt = document.getElementById('trap-count');
    if (cnt) cnt.textContent = traps.length ? String(traps.length) : '';
    if (!traps.length) {
      results.append(h('div.empty', icon('trap'), h('p', running ? 'Looking… traps appear here as they are found.' : 'Pick a start and press Find traps.')));
    }
    for (const t of traps) results.append(trapCard(t));
    drawPitfalls();
    last = { state: { ...st }, traps, pitfalls };
  }

  function drawPitfalls() {
    clear(pitBox);
    if (!pitfalls.length) return;
    pitBox.append(h('h3', { style: { marginTop: '18px' } }, 'Pitfalls for your side'), h('p.small.muted', 'Popular moves for your side that lose. Avoid them.'));
    for (const p of pitfalls.slice(0, 12)) {
      const b = Board.fromFen(p.fen);
      const ref = []; const bb = b.made(b.parseUci(p.move));
      for (const u of p.refute.slice(0, 3)) { const m = bb.parseUci(u); if (!m) break; ref.push(bb.san(m)); bb.make(m); }
      pitBox.append(h('div.pitfall', h('b', { style: { color: 'var(--c-mistake)' } }, p.san + '?'), h('span.small', ` ${pct(p.p)} of players at this level play it, then `), h('b.small', ref.join(' ')), h('span.small.dim', ` (win chance −${pct(p.drop)})`)));
    }
  }

  function lineParts(parts) {
    const mark = { bait: '?', sting: '!', greed: '??' };
    return parts.map((p) => h('span.' + p.kind, p.text + (mark[p.kind] || '') + ' '));
  }

  function payChip(pay, what) {
    return pay.type === 'mate' ? h('span.chip.bad', `Mate in ${pay.mateIn}`) : pay.type === 'material' ? h('span.chip.good', 'Wins ' + what) : pay.type === 'pawn' ? h('span.chip.good', 'Wins a pawn') : h('span.chip.warn', 'Winning attack');
  }

  function trapCard(t) {
    const start = Board.fromFen(t.startFen);
    const greedRow = t.greed ? h('div.greed-row',
      h('span.small', h('b', pct(t.greed.p)), ` answer ${t.stingSan} with`),
      h('span.line-text.small', lineParts(trapLine(t, start, { greed: true }).slice(t.setup.length + 2))),
      payChip(t.greed.pay, t.story.greedWhat)) : null;
    const card = h('div.trap-card' + (selected === t ? '.on' : ''), { onclick: () => select(t) },
      h('div.trap-meter-col',
        h('div.big-pct', pct(t.fall)), h('div.small.dim', 'fall for it'),
        h('div.fallbar', h('i', { style: { width: Math.min(100, t.fall * 100 * 2) + '%' } }))),
      h('div',
        h('div.row', h('b.grow', t.name), payChip(t.payoff, t.story.what), t.stingSac >= 200 ? h('span.chip.accent', { title: 'The punishing move is a real sacrifice' }, 'sacrifice!') : null),
        h('div.line-text', lineParts(trapLine(t, start))),
        greedRow,
        h('div.meter',
          h('div', h('b', pct(t.reach)), h('span', 'of games get here')),
          h('div', h('b', '+' + pct(t.swing)), h('span', t.greed ? 'expected swing vs real replies' : 'win chance swing')),
          t.realScore !== null && t.realN >= 30 ? h('div', h('b', pct(t.realScore)), h('span', `scored by the ${fmtN(t.realN)} who played ${t.baitSan}`)) : null,
          h('div', h('b', String(t.punish.length)), h('span', 'moves to cash in'))),
        h('div.row', { style: { gap: '6px', marginTop: '8px' }, onclick: (e) => e.stopPropagation() },
          h('button.btn.small.primary', { onclick: () => addToOpening(t) }, icon('plus'), 'Add to opening'),
          h('button.btn.small', { onclick: () => { select(t); player.go(t.setup.length + 2); } }, icon('play'), 'Show'))));
    return card;
  }

  function select(t, greedMode = !!t.greed) {
    selected = t;
    for (const c of results.children) c.classList.remove('on');
    const idx = traps.indexOf(t);
    if (results.children[idx]) results.children[idx].classList.add('on');
    const show = trapShow(t, greedMode);
    player.load({ start: Board.fromFen(t.startFen), ...show, orientation: t.side });
    clear(detail);
    const band = BANDS[Math.round(t.band)]?.label || '';
    detail.append(h('div.row', { style: { marginTop: '10px' } }, h('h3.grow', t.name),
      t.greed ? segmented([['greed', 'Greedy reply'], ['best', 'Best defence']], greedMode ? 'greed' : 'best', (v) => select(t, v === 'greed')) : null));
    const txt = [`${pct(t.fall)} of opponents rated ${band} play ${t.baitSan} here${t.fromData === 'model' ? ' (estimated by the human move model)' : ''}.`];
    txt.push(`Against the best defence your win chance goes from ${pct(t.winBefore)} to ${pct(t.winAfter)}.`);
    if (t.greed) txt.push(`But ${pct(t.greed.p)} answer ${t.stingSan} with ${t.greed.replySan}, and then ${t.story.greedWhat.startsWith('mate') ? 'it is ' + t.story.greedWhat : 'you win ' + t.story.greedWhat}: expected win chance ${pct(t.practical)}.`);
    detail.append(h('p.small.muted', txt.join(' ')));
  }

  async function addToOpening(t) {
    let op = t.from?.opId ? await repo.get(t.from.opId) : null;
    let startId = t.from?.node || 'r';
    const prefix = t.from?.prefix || null;
    const startKey = Board.fromFen(t.startFen).key();
    // where the scan started, inside `o` (adding the moves that lead there when needed)
    const anchor = (o) => {
      const ids = o.findByKey(startKey);
      if (ids.length) return ids[0];
      if (prefix && o.startFen === START_FEN) {
        let id = 'r';
        for (const u of prefix) { const r = o.addMove(id, u); if (!r) return null; id = r.id; }
        return id;
      }
      return Board.fromFen(o.startFen).key() === startKey ? 'r' : null;
    };
    if (!op || !op.node(startId)) {
      const choice = await modal((box, close) => {
        box.append(h('h2', 'Add this trap to…'), h('p.small.muted', 'The moves that lead to it are added too.'),
          h('div.list', ops.map((o) => h('div.item', { onclick: () => close(o) }, h('span.color-dot', { style: { background: o.color } }), h('span.grow', o.name), h('span.chip', o.side))),
            h('div.item', { onclick: () => close('new') }, icon('plus'), h('b', 'A new opening'))), h('div.actions', h('button.btn.ghost', { onclick: () => close(null) }, 'Cancel')));
      });
      if (!choice) return;
      if (choice === 'new') {
        const fromStart = !!prefix;
        op = Opening.create({ name: t.from?.name ? `${t.from.name}: ${t.name}` : t.name, side: t.side, startFen: fromStart ? START_FEN : t.startFen, tags: ['trap'] });
      } else op = choice;
      startId = anchor(op);
      if (!startId) { toast('That opening never reaches this position. Add it to a new opening instead.', 'bad'); return; }
    }
    const id = addTrapToOpening(op, startId, t);
    if (!id) { toast('Could not add this line', 'bad'); return; }
    await repo.save(op);
    toast(`Added "${t.name}" to ${op.name}`, 'good');
    location.hash = `#/edit/${op.id}?node=${id}`;
  }

  return { destroy() { player.destroy(); if (running) { running.stop = true; enginePool().cancelAll(); } } };
}
