// "What do real players play here?" with an engine check on each popular move,
// so traps (popular moves that lose) and pitfalls (for your own side) light up.
import { h, clear, fmtN, pct } from '../ui/dom.js';
import { human, BANDS } from '../human/human.js';
import { settings, setSetting } from '../settings.js';
import { enginePool } from '../engine/engines.js';
import { scoreCp, winProb, fmtScore } from '../engine/stockfish.js';
import { WHITE } from '../core/board.js';
import { ready } from '../state.js';
import { fmtSan } from './movelist.js';

export function createHumanPanel(ed) {
  const bandBox = h('div.btn-group.band-group');
  const src = h('span.chip');
  const body = h('div');
  const foot = h('div.row.small.dim', { style: { marginTop: '6px' } });
  const el = h('div.human-panel', h('div.row.sub-head.wrap', h('b', 'Real players'), src, h('div.spacer'), bandBox), body, foot);
  let gen = 0;

  function drawBands() {
    clear(bandBox);
    for (const b of BANDS) {
      bandBox.append(h('button' + (Math.round(settings.band) === b.id ? '.on' : ''), { title: b.label, onclick: () => { setSetting('band', b.id); drawBands(); update(); } }, b.short.replace('1200s-1400s', '1200+').replace('1500s-1700s', '1500+').replace('1800s-2000s', '1800+')));
    }
  }
  drawBands();

  async function update() {
    const my = ++gen;
    const id = ed.cur;
    const b = ed.op.boardAt(id);
    clear(body); clear(foot);
    if (!human.tree && !human.model) {
      body.append(h('div.row.small.dim', h('span.spinner'), 'Loading real-game data…'));
      await ready.human;
      if (my !== gen) return;
    }
    if (!b.hasLegalMove()) { body.append(h('div.small.dim', 'No moves here.')); src.textContent = ''; return; }
    const prev = id !== 'r' ? ed.op.node(id).uci : '';
    let dist = human.distribution(b, { band: settings.band, prev, source: settings.humanSource === 'personal' && human.personal ? 'personal' : 'auto' });
    let live = null;
    if (settings.useExplorer && human.explorerToken) {
      try { live = await human.explorer(b, settings.band); } catch (e) { foot.append(h('span', { style: { color: 'var(--warn)' } }, e.message)); }
      if (my !== gen) return;
    }
    if (live && live.total) dist = { moves: live.moves, total: live.total, source: 'explorer' };
    const band = BANDS[Math.round(settings.band)];
    src.textContent = dist.source === 'explorer' ? `Lichess live · ${fmtN(dist.total)} games` : dist.source === 'tree' ? `${fmtN(dist.total)} games · ${band.short}` : dist.source === 'mixed' ? `${dist.total} games + model` : dist.source === 'personal' ? `your scouted player · ${dist.total} games` : 'model estimate';
    src.className = 'chip' + (dist.source === 'tree' || dist.source === 'explorer' ? '.good' : '');
    const mine = ed.op.toMove(id) === ed.op.side;
    const rows = dist.moves.filter((x) => x.p >= 0.005).slice(0, 10);
    const table = h('table.human-table', h('tr', h('th', 'Move'), h('th', 'Played'), h('th.r', 'Games'), h('th.r', 'Score'), h('th.r', 'Engine')));
    const cells = new Map();
    for (const x of rows) {
      const san = b.san(x.move);
      const inTree = ed.op.node(id).children.some((c) => ed.op.node(c).uci === x.uci);
      const evalCell = h('td.r.eval-cell', h('span.dim', '·'));
      cells.set(x.uci, { evalCell, x });
      const tr = h('tr' + (inTree ? '.in-tree' : ''), { title: inTree ? 'Already in your opening' : 'Click to add this move', onclick: () => ed.play(x.uci) },
        h('td', h('b', fmtSan(san)), inTree ? h('span.dot', '•') : null),
        h('td', h('div.row', { style: { gap: '6px' } }, h('div.bar.grow', h('i', { style: { width: Math.max(2, x.p * 100) + '%' } })), h('span.small', pct(x.p, x.p < 0.1 ? 1 : 0)))),
        h('td.r.small.dim', x.n ? fmtN(x.n) : '–'),
        h('td.r.small', x.score === null || x.score === undefined ? h('span.dim', '–') : pct(x.score)),
        evalCell);
      table.append(tr);
    }
    body.append(table);
    if (!rows.length) body.append(h('div.small.dim', 'No data.'));
    foot.append(h('span', mine ? 'Your move. Popular mistakes here are pitfalls to avoid.' : 'Their move. Popular mistakes here are traps you can set.'));
    radar(b, rows, cells, mine, my);
  }

  /** Engine verdict on each popular move (cached in the pool). */
  async function radar(b, rows, cells, mine, my) {
    const pool = enginePool();
    const depth = Math.min(settings.batchDepth || 14, 14);
    const evals = new Map();
    const jobs = rows.slice(0, 7).map(async (x) => {
      const after = b.made(x.move);
      if (!after.hasLegalMove()) { evals.set(x.uci, after.inCheck() ? 10000 : 0); return; }
      try {
        const res = await pool.analyse({ fen: after.fen(), depth, multipv: 1, stale: () => my !== gen });
        if (my !== gen) return;
        const s = -scoreCp(res.lines[0]); // mover's view
        evals.set(x.uci, s);
      } catch { /* cancelled */ }
    });
    await Promise.all(jobs);
    if (my !== gen || !evals.size) return;
    const best = Math.max(...evals.values());
    const wb = winProb(best);
    for (const [u, s] of evals) {
      const c = cells.get(u);
      if (!c) continue;
      const drop = wb - winProb(s);
      const w = b.stm === WHITE ? s : -s;
      clear(c.evalCell);
      const label = fmtScore(w);
      if (drop >= (settings.trapMinDrop || 0.25) && c.x.p >= (settings.trapMinFall || 0.06)) {
        c.evalCell.append(h('span.chip' + (mine ? '.warn' : '.trap-chip'), { title: mine ? 'Popular but losing for you' : `${pct(c.x.p)} of players fall for this` }, mine ? 'Pitfall' : 'Trap!'), ' ', h('span.small', label));
      } else if (drop >= 0.1) c.evalCell.append(h('span.small', { style: { color: 'var(--c-mistake)' } }, '? ' + label));
      else c.evalCell.append(h('span.small' + (drop < 0.02 ? '.best-ev' : ''), label));
    }
  }

  return { el, update, drawBands };
}
