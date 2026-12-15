// Scout a player: their real openings from Lichess or Chess.com, how they score
// in each, an explorer of the moves they actually play, and one click to make
// them the opponent for the trap finder, the human panel and sparring.
import { h, clear, toast, fmtN, pct, timeAgo, confirmBox, plural } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { BoardView } from '../ui/board.js';
import { segmented } from './home.js';
import { ready } from '../state.js';
import { settings, setSetting } from '../settings.js';
import { local } from '../store.js';
import { Board, WHITE, BLACK, uci as uciOf } from '../core/board.js';
import { openingByIndex, nameAt } from '../rep/openings.js';
import { sanLine } from '../rep/pgn.js';
import { scoutPlayer, saveScout, listScouts, getScout, deleteScout, setActiveScout, activeScoutId, SPEEDS } from '../human/scout.js';
import { fmtSan } from '../editor/movelist.js';

let current = null; // the last scout shown, kept while moving around

export async function render(view, { args }) {
  await ready.openings;
  const page = h('div.page.wide');
  view.append(page);
  const form = { platform: local.get('scoutPlatform', 'lichess'), user: local.get('scoutUser', ''), max: local.get('scoutMax', 300), speeds: local.get('scoutSpeeds', ['blitz', 'rapid']) };
  let abort = null;

  const savedBox = h('div.row.wrap', { style: { gap: '8px' } });
  const userIn = h('input', { type: 'text', placeholder: 'Username', value: form.user, spellcheck: false, autocomplete: 'off', style: { width: '220px' }, onkeydown: (e) => { if (e.key === 'Enter') go(); } });
  const speedBox = h('div.row.wrap', { style: { gap: '6px' } });
  const status = h('div.small.dim', { style: { minHeight: '18px' } });
  const goBtn = h('button.btn.primary', { onclick: () => go() }, icon('scout'), 'Scout');
  const report = h('div', { style: { marginTop: '18px' } });

  function drawSpeeds() {
    clear(speedBox);
    for (const [k, label] of SPEEDS[form.platform]) {
      speedBox.append(h('button.chip-btn' + (form.speeds.includes(k) ? '.on' : ''), { onclick: (e) => {
        form.speeds = form.speeds.includes(k) ? form.speeds.filter((x) => x !== k) : [...form.speeds, k];
        local.set('scoutSpeeds', form.speeds);
        e.currentTarget.classList.toggle('on');
      } }, label));
    }
  }
  async function drawSaved() {
    clear(savedBox);
    const list = await listScouts();
    if (!list.length) return;
    const act = activeScoutId();
    savedBox.append(h('span.small.muted', 'Scouted:'));
    for (const s of list) {
      savedBox.append(h('span.chip-btn' + (current?.id === s.id ? '.on' : ''), { onclick: async () => { const r = await getScout(s.id); if (r) { current = r; drawSaved(); drawReport(); } } },
        s.id === act ? icon('target', 'tiny') : null, `${s.user} · ${s.platform === 'chesscom' ? 'Chess.com' : 'Lichess'} · ${s.n}`,
        h('i.x', { title: 'Delete', onclick: async (e) => { e.stopPropagation(); if (await confirmBox('Delete this scout?', `${s.user}'s ${plural(s.n, 'game')} ${s.n === 1 ? 'is' : 'are'} removed from this browser.`, 'Delete', true)) { await deleteScout(s.id); if (current?.id === s.id) { current = null; drawReport(); } drawSaved(); } } }, '×')));
    }
  }

  page.append(
    h('div.page-head', h('div.grow', h('h1', 'Scout a player'), h('div.sub', 'See what someone really plays, where they score badly, and prepare traps against their own moves. Games come straight from Lichess or Chess.com (public games only); nothing is sent anywhere else.'))),
    h('div.card.col', { style: { gap: '12px' } },
      h('div.row.wrap', { style: { gap: '10px' } },
        segmented([['lichess', 'Lichess'], ['chesscom', 'Chess.com']], form.platform, (v) => { form.platform = v; local.set('scoutPlatform', v); form.speeds = form.speeds.filter((x) => SPEEDS[v].some(([k]) => k === x)); if (!form.speeds.length) form.speeds = ['blitz', 'rapid']; drawSpeeds(); }),
        userIn,
        h('select', { style: { width: '150px' }, onchange: (e) => { form.max = +e.target.value; local.set('scoutMax', form.max); } }, [100, 300, 600, 1000].map((n) => h('option', { value: n, selected: form.max === n }, `Last ${n} games`))),
        goBtn),
      h('div.row.wrap', { style: { gap: '10px' } }, h('span.small.muted', 'Time controls'), speedBox),
      status, savedBox),
    report);

  async function go() {
    if (abort) { abort.abort(); return; }
    const user = userIn.value.trim();
    if (!/^[A-Za-z0-9_-]{2,30}$/.test(user)) { status.textContent = 'Type a username (letters, digits, _ and -).'; return; }
    local.set('scoutUser', user);
    abort = new AbortController();
    goBtn.replaceChildren(icon('stop'), 'Stop');
    status.textContent = `Downloading ${user}'s games from ${form.platform === 'chesscom' ? 'Chess.com' : 'Lichess'}…`;
    try {
      const rec = await scoutPlayer({ platform: form.platform, user, max: form.max, speeds: form.speeds, signal: abort.signal, onProgress: (n) => { status.textContent = `${plural(n, 'game')} read…`; } });
      if (!rec.games.length) { status.textContent = `No standard games found for ${user} with these time controls.`; return; }
      await saveScout(rec);
      current = rec;
      status.textContent = `Read ${plural(rec.games.length, 'game')}.`;
      drawSaved();
      drawReport();
    } catch (e) {
      if (e?.name === 'AbortError') status.textContent = 'Stopped.';
      else status.textContent = (e?.message || String(e)) + (e instanceof TypeError ? ' (network problem or the site blocked the request)' : '');
    } finally {
      abort = null;
      goBtn.replaceChildren(icon('scout'), 'Scout');
    }
  }

  // ------------------------------------------------------------------ report
  let explorer = null;
  function drawReport() {
    explorer?.destroy();
    explorer = null;
    clear(report);
    const r = current;
    if (!r) { report.append(h('div.card.empty', icon('scout'), h('p', 'Scout someone to see their openings.'), h('p.small.dim', 'Tip: scout yourself to find the holes in your own repertoire.'))); return; }
    const g = r.games;
    const as = (c) => g.filter((x) => x.c === c);
    const wdl = (list) => { const w = list.filter((x) => x.r === 1).length, d = list.filter((x) => x.r === 0.5).length; return { n: list.length, w, d, l: list.length - w - d, score: list.length ? (w + d / 2) / list.length : 0 }; };
    const avg = Math.round(g.reduce((a, x) => a + (x.me || 0), 0) / Math.max(1, g.filter((x) => x.me).length));
    const active = activeScoutId() === r.id;
    const useBtn = h('button.btn' + (active ? '.primary' : ''), { onclick: () => {
      const on = activeScoutId() !== r.id;
      setActiveScout(on ? r : null);
      if (on) setSetting('humanSource', 'personal'); else if (settings.humanSource === 'personal') setSetting('humanSource', 'auto');
      toast(on ? `${r.user} is now your opponent in the trap finder, the human panel and sparring` : 'Back to everyone\'s moves', 'good', 3500);
      drawSaved(); drawReport();
    } }, icon('target'), active ? `Opponent: ${r.user}` : 'Use as my opponent');
    report.append(h('div.card', h('div.row.wrap', { style: { gap: '12px' } },
      h('div.grow', h('h2', { style: { margin: 0 } }, r.user), h('div.small.dim', `${r.platform === 'chesscom' ? 'Chess.com' : 'Lichess'} · ${plural(g.length, 'game')} · rated about ${avg || '?'} · scouted ${timeAgo(r.fetched)}`)),
      useBtn,
      h('a.btn', { href: '#/traps' }, icon('trap'), 'Trap Lab')),
      h('p.small.muted', { style: { margin: '8px 0 0' } }, active ? `The trap finder, the human panel and sparring now expect ${r.user}'s own moves wherever they have played the position, and everyone's moves elsewhere.` : 'Make them your opponent to find traps against the moves they really play.')));

    const cols = h('div.grid.c2', { style: { gap: '16px', marginTop: '16px' } });
    for (const c of [WHITE, BLACK]) {
      const list = as(c);
      const s = wdl(list);
      const box = h('div.card.col', { style: { gap: '8px' } },
        h('div.row', h('h3', { style: { margin: 0 } }, c === WHITE ? '♔ As White' : '♚ As Black'), h('div.spacer'), h('span.small.dim', plural(s.n, 'game'))),
        s.n ? wdlBar(s) : h('p.small.dim', 'No games with this colour.'));
      if (s.n) {
        // their openings by family (the part of the name before the colon), with their most common line
        const by = new Map();
        for (const x of list) {
          const e = x.o >= 0 ? openingByIndex(x.o) : null;
          const fam = e ? e.name.split(':')[0] : 'Unnamed lines';
          const row = by.get(fam) || { fam, games: [], lines: new Map() };
          row.games.push(x);
          if (e) row.lines.set(e.idx, (row.lines.get(e.idx) || 0) + 1);
          by.set(fam, row);
        }
        const rows = [...by.values()].sort((a, b) => b.games.length - a.games.length).slice(0, 10);
        const table = h('div.list.scout-table');
        for (const row of rows) {
          const topIdx = [...row.lines.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
          const e = topIdx !== undefined ? openingByIndex(topIdx) : null;
          const ws = wdl(row.games);
          const weak = ws.n >= 4 && ws.score < 0.4, strong = ws.n >= 4 && ws.score >= 0.65;
          const sub = e && e.name !== row.fam ? `most often ${e.name.slice(row.fam.length + 2) || e.name}` : '';
          table.append(h('div.item', { title: e ? `${e.eco} ${e.name}` : '', onclick: () => { if (e) explorerTo(e.moves.split(' '), c); } },
            h('span.chip.eco', e ? e.eco : '–'),
            h('div.grow.col', { style: { gap: '1px', minWidth: 0 } }, h('b.ellipsis', row.fam), h('span.small.dim.ellipsis', `${ws.n} game${ws.n === 1 ? '' : 's'} · ${pct(ws.score)} score${sub ? ' · ' + sub : ''}`)),
            weak ? h('span.chip.good', 'weak spot') : strong ? h('span.chip.bad', 'their weapon') : null,
            e ? h('a.icon-btn', { title: 'Find traps against this', href: `#/traps?moves=${encodeURIComponent(e.moves)}&side=${c === WHITE ? 'black' : 'white'}`, onclick: (ev) => { ev.stopPropagation(); if (activeScoutId() !== r.id) { setActiveScout(r); setSetting('humanSource', 'personal'); } } }, icon('trap')) : null));
        }
        box.append(h('b.small', 'Their openings'), table);
      }
      cols.append(box);
    }
    report.append(cols);

    // explorer
    const ex = h('div.card', { style: { marginTop: '16px' } });
    report.append(ex);
    explorer = makeExplorer(ex, r);
  }

  function explorerTo(ucis, color) { explorer?.goto(ucis, color); explorer?.el.scrollIntoView({ behavior: settings.reduceMotion ? 'auto' : 'smooth', block: 'start' }); }

  drawSpeeds();
  if (!current && args[0]) current = await getScout(decodeURIComponent(args[0]));
  if (!current) { const id = activeScoutId() || (await listScouts())[0]?.id; if (id) current = await getScout(id); }
  await drawSaved();
  drawReport();
  return { destroy() { abort?.abort(); explorer?.destroy(); } };
}

function wdlBar(s) {
  const seg = (n, cls) => (n ? h('i.' + cls, { style: { flex: String(n) }, title: `${n}` }) : null);
  return h('div.col', { style: { gap: '4px' } },
    h('div.wdl-bar', seg(s.w, 'w'), seg(s.d, 'd'), seg(s.l, 'l')),
    h('div.small.dim', `${s.w} won · ${s.d} drawn · ${s.l} lost · score ${pct(s.score)}`));
}

/** Step through the positions of their games: their own choices on their turn, their opponents' otherwise. */
function makeExplorer(el, r) {
  let color = local.get('scoutColor', WHITE);
  let path = [];
  const bv = new BoardView({ orientation: color === WHITE ? 'white' : 'black', movable: 'both', onMove: (u) => { const b = boardOf(path); const m = b.parseUci(u); if (m) { path = [...path, uciOf(m)]; draw(); } } });
  const table = h('div.list.scout-moves');
  const crumbs = h('div.small.mono', { style: { minHeight: '18px' } });
  const colorSeg = () => segmented([[String(WHITE), `When ${r.user} is White`], [String(BLACK), `When ${r.user} is Black`]], String(color), (v) => { color = +v; local.set('scoutColor', color); bv.setOrientation(color === WHITE ? 'white' : 'black'); draw(); });
  let seg = colorSeg();
  const head = h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
    h('h3', { style: { margin: 0 } }, 'Explorer'),
    seg,
    h('div.spacer'),
    h('button.btn.small', { onclick: () => { path = path.slice(0, -1); draw(); } }, icon('prev'), 'Back'),
    h('button.btn.small.ghost', { onclick: () => { path = []; draw(); } }, 'Start'));
  const info = h('div.small.muted');
  el.append(head, h('div.scout-explorer', h('div', bv.el), h('div.col', { style: { gap: '8px', minWidth: 0 } }, crumbs, info, table)));

  function boardOf(ucis) { const b = Board.start(); for (const u of ucis) { const m = b.parseUci(u); if (!m) break; b.make(m); } return b; }
  function draw() {
    const b = boardOf(path);
    bv.setPosition(b, path[path.length - 1] || null);
    const theirTurn = b.stm === color;
    const e = r.tree.get(b.key());
    clear(table);
    const moves = [];
    crumbs.textContent = path.length ? sanLine(Board.start(), path.map((u, i) => boardOf(path.slice(0, i)).parseUci(u)), 0) : 'Starting position';
    const name = nameAt(b);
    if (e) {
      const legal = b.legalMoves();
      for (const [k, x] of e.moves) {
        const n = theirTurn ? x.byPlayer : x.n - x.byPlayer;
        if (n <= 0) continue;
        const m = legal.find((y) => (y & 0x7fff) === k);
        if (m) moves.push({ m, n, score: x.n ? x.score / x.n : null });
      }
    }
    moves.sort((a, b2) => b2.n - a.n);
    const total = moves.reduce((a, x) => a + x.n, 0);
    info.textContent = (name ? `${name.eco} ${name.name}. ` : '') + (total ? (theirTurn ? `${r.user} chose here ${total} time${total === 1 ? '' : 's'}:` : `Their opponents played here ${total} time${total === 1 ? '' : 's'}:`) : 'No games reached this position.');
    for (const x of moves.slice(0, 12)) {
      const u = uciOf(x.m);
      const scoreMine = x.score === null ? null : theirTurn ? x.score : 1 - x.score; // the scouted player's score
      table.append(h('div.item', { onclick: () => { path = [...path, u]; draw(); } },
        h('b', { style: { width: '64px' } }, fmtSan(b.san(x.m))),
        h('div.grow', h('div.progress', h('i', { style: { width: Math.round((x.n / total) * 100) + '%' } }))),
        h('span.small', { style: { width: '46px', textAlign: 'right' } }, pct(x.n / total)),
        h('span.small.dim', { style: { width: '58px', textAlign: 'right' } }, `${x.n} game${x.n === 1 ? '' : 's'}`),
        scoreMine === null ? null : h('span.chip' + (scoreMine < 0.4 ? '.good' : scoreMine > 0.6 ? '.bad' : ''), { title: `${r.user}'s score after this move` }, pct(scoreMine))));
    }
    bv.setAuto('extra', moves.slice(0, 3).map((x, i) => ({ orig: uciOf(x.m).slice(0, 2), dest: uciOf(x.m).slice(2, 4), brush: i === 0 ? (theirTurn ? 'red' : 'blue') : 'paleGrey' })));
  }
  draw();
  return {
    el,
    goto(ucis, c) { color = c; local.set('scoutColor', c); const s2 = colorSeg(); seg.replaceWith(s2); seg = s2; bv.setOrientation(c === WHITE ? 'white' : 'black'); path = ucis.slice(); draw(); },
    destroy() { bv.destroy(); },
  };
}
