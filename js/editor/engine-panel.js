// Live Stockfish analysis for the editor: MultiPV lines, eval bar, arrows,
// and node evals that feed move grading.
import { h, clear } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { liveEngine } from '../engine/engines.js';
import { scoreCp, fmtScore } from '../engine/stockfish.js';
import { settings, setSetting } from '../settings.js';
import { WHITE } from '../core/board.js';
import { fmtSan } from './movelist.js';

const cache = new Map();

export function toWhite(info, stm) {
  const s = scoreCp(info);
  return stm === WHITE ? s : -s;
}

export function createEnginePanel(ed) {
  const status = h('span.small.dim', '');
  const toggle = h('input', { type: 'checkbox', checked: settings.engineOn, onchange: () => setSetting('engineOn', toggle.checked) });
  const linesSel = h('select.mini-select', { title: 'Lines', onchange: (e) => { setSetting('engineLines', +e.target.value); update(true); } },
    [1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: settings.engineLines === n }, `${n} line${n > 1 ? 's' : ''}`)));
  const body = h('div.engine-lines');
  const el = h('div.engine-panel',
    h('div.row.sub-head', h('label.switch', toggle, h('b', 'Stockfish 19')), h('span.chip', 'lite'), status, h('div.spacer'), linesSel),
    body);

  let gen = 0, timer = null, renderTimer = null, pending = null;

  function showLines(res, b, final) {
    clear(body);
    const lines = (res.lines || []).filter(Boolean).slice(0, settings.engineLines);
    if (!lines.length) { body.append(h('div.small.dim', 'Thinking…')); return; }
    const arrows = [];
    lines.forEach((ln, i) => {
      const w = toWhite(ln, b.stm);
      const mateW = ln.mate === null || ln.mate === undefined ? null : (b.stm === WHITE ? ln.mate : -ln.mate);
      const sc = h('span.sc' + (w >= 0 ? '.w' : '.b'), fmtScore(w, mateW));
      const sans = [];
      const bb = b.clone();
      for (const u of ln.pv.slice(0, 14)) {
        const m = bb.parseUci(u);
        if (!m) break;
        const ply = (bb.fullmove - 1) * 2 + (bb.stm === WHITE ? 0 : 1);
        const num = bb.stm === WHITE ? `${bb.fullmove}.` : sans.length === 0 ? `${bb.fullmove}…` : '';
        sans.push(num + fmtSan(bb.san(m)));
        bb.make(m);
        void ply;
      }
      const row = h('div.line', { title: 'Click to play this line\'s first move', onclick: () => ed.play(ln.pv[0]) }, sc, h('span.pv', h('b', sans[0] || ''), ' ' + sans.slice(1).join(' ')));
      body.append(row);
      if (ln.pv[0] && i < 2) arrows.push({ orig: ln.pv[0].slice(0, 2), dest: ln.pv[0].slice(2, 4), brush: i === 0 ? 'engine' : 'engine2' });
    });
    if (settings.engineArrows) ed.board.setAuto('engine', arrows); else ed.board.setAuto('engine', []);
    const top = lines[0];
    const w = toWhite(top, b.stm);
    ed.setEval(w, top.mate === null || top.mate === undefined ? null : (b.stm === WHITE ? top.mate : -top.mate));
    status.textContent = `depth ${res.depth || top.depth}${final ? '' : '…'}`;
  }

  function storeEval(id, res, b) {
    const n = ed.op.node(id);
    if (!n || !res.lines?.length) return;
    const top = res.lines[0];
    const d = res.depth || top.depth;
    if (d < 12 || (n.eval && n.eval.d >= d)) return;
    const second = res.lines[1] ? toWhite(res.lines[1], b.stm) : null;
    n.eval = { cp: toWhite(top, b.stm), d, best: top.pv[0] || null, second };
    ed.evalChanged(id);
  }

  function update(force = false) {
    clearTimeout(timer);
    clearTimeout(renderTimer); renderTimer = null;
    pending = null;
    const id = ed.cur;
    const b = ed.op.boardAt(id);
    gen++;
    toggle.checked = !!settings.engineOn;
    if (!settings.engineOn) {
      liveEngine().cancelAll();
      clear(body); body.append(h('div.small.dim', 'Engine is off. Press E or flip the switch.'));
      status.textContent = '';
      ed.board.setAuto('engine', []);
      ed.setEval(null);
      return;
    }
    if (!b.hasLegalMove()) {
      clear(body);
      const mate = b.inCheck();
      body.append(h('div.small', mate ? 'Checkmate.' : 'Stalemate.'));
      ed.board.setAuto('engine', []);
      ed.setEval(mate ? (b.stm === WHITE ? -10000 : 10000) : 0, mate ? 0 : null);
      status.textContent = '';
      return;
    }
    const fen = b.fen();
    const c = cache.get(fen);
    if (c) showLines(c, b, true);
    else { clear(body); body.append(h('div.row.small.dim', h('span.spinner'), 'Starting Stockfish…')); }
    if (c && c.depth >= settings.engineDepth && c.lines.length >= settings.engineLines && !force) { storeEval(id, c, b); return; }
    const my = gen;
    timer = setTimeout(() => {
      const eng = liveEngine();
      eng.cancelAll();
      eng.analyse({
        fen, multipv: settings.engineLines, depth: settings.engineDepth,
        onInfo: (lines) => {
          if (my !== gen) return;
          pending = { fen, lines, depth: lines[0]?.depth || 0 };
          if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = null; if (my === gen && pending) showLines(pending, b, false); }, 120);
        },
      }).then((res) => {
        if (my !== gen) return;
        cache.set(fen, res);
        if (cache.size > 3000) cache.delete(cache.keys().next().value);
        showLines(res, b, true);
        storeEval(id, res, b);
      }).catch((e) => {
        if (e?.cancelled || my !== gen) return;
        clear(body);
        body.append(h('div.row.small', { style: { color: 'var(--bad)', gap: '8px' } }, 'Engine error: ' + (e?.message || e), h('button.btn.small', { onclick: () => update(true) }, icon('refresh'), 'Retry')));
      });
    }, c ? 60 : 140);
  }

  function stop() { gen++; clearTimeout(timer); clearTimeout(renderTimer); renderTimer = null; pending = null; liveEngine().cancelAll(); }

  /** Best move found so far for the current position (UCI) or null. */
  function best() {
    const b = ed.op.boardAt(ed.cur);
    const c = cache.get(b.fen());
    const fen = b.fen();
    return (c?.lines?.[0]?.pv?.[0]) || (pending?.fen === fen ? pending.lines?.[0]?.pv?.[0] : null) || null;
  }

  return { el, update, stop, best, icon };
}
