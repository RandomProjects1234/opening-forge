// Editor "Traps" tab: traps already in this opening, and a quick scan from the
// current position with the human-like trap finder.
import { h, clear, toast, pct, plural } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { scanTraps, addTrapToOpening, trapLine } from '../analysis/traps.js';
import { lineText } from '../rep/pgn.js';
import { settings } from '../settings.js';
import { BANDS } from '../human/human.js';
import { ready } from '../state.js';
import { Board } from '../core/board.js';

export function createTrapsPanel(ed) {
  const tagged = h('div');
  const results = h('div');
  const status = h('div.small.dim');
  const btn = h('button.btn.small.primary', { onclick: () => run() }, icon('trap'), 'Scan from this position');
  const el = h('div.col', h('div.lbl', 'In this opening'), tagged, h('hr'),
    h('div.row.wrap', btn, h('a.btn.small', { href: `#/traps/${ed.op.id}`, onclick: (e) => { e.currentTarget.href = `#/traps/${ed.op.id}?node=${ed.cur}`; } }, icon('target'), 'Open Trap Lab')),
    status, results);
  let running = null, found = [], scannedAt = null;

  function drawTagged() {
    clear(tagged);
    const ids = [];
    ed.op.walk((n) => { if (n.tags?.includes('trap')) ids.push(n.id); });
    if (!ids.length) { tagged.append(h('div.small.dim', 'No moves tagged as traps yet. Scan below, or tag a move in the Notes tab.')); return; }
    for (const id of ids) {
      tagged.append(h('div.trap-mini', { onclick: () => ed.goto(id) }, h('b', lineText(ed.op, id).split(' ').slice(-3).join(' ')), h('div.meta', h('span', ed.op.node(id).comment?.slice(0, 120) || 'Trap'))));
    }
  }

  async function run() {
    if (running) { running.stop = true; return; }
    await ready.human;
    const token = running = { stop: false };
    found = [];
    scannedAt = ed.cur;
    clear(results);
    btn.replaceChildren(icon('x'), 'Stop');
    const start = ed.op.boardAt(ed.cur);
    status.textContent = `Looking for traps against ${BANDS[Math.round(settings.band)].label} players…`;
    await scanTraps({
      start, side: ed.op.side, op: ed.op, band: settings.band, maxPositions: 40, stale: () => token.stop || ed.destroyed,
      onTrap: (t) => { if (token !== running) return; found.push(t); found.sort((a, b) => b.value - a.value); draw(); },
      onProgress: ({ done, max }) => { if (token === running) status.textContent = `Checked ${done} of up to ${max} positions… ${plural(found.length, 'trap')}`; },
    }).catch((e) => console.warn(e));
    if (token !== running) return;
    running = null;
    btn.replaceChildren(icon('trap'), 'Scan from this position');
    status.textContent = found.length ? `${plural(found.length, 'trap')} found. Add the ones you like.` : 'No traps found from here with the current settings. Try a lower "fall for it" threshold in the Trap Lab.';
  }

  function draw() {
    clear(results);
    const start = ed.op.boardAt(scannedAt);
    for (const t of found.slice(0, 12)) {
      const parts = trapLine(t, Board.fromFen(t.startFen));
      results.append(h('div.trap-mini',
        h('div.row', h('b.grow', t.name), h('span.chip.trap-chip', pct(t.fall) + ' fall'), h('button.btn.small', { onclick: (e) => { e.stopPropagation(); add(t); } }, icon('plus'), 'Add')),
        h('div.line-text.small', parts.map((p) => h('span.' + p.kind, p.text + (p.kind === 'bait' ? '?' : p.kind === 'sting' ? '!' : '') + ' '))),
        h('div.meta', h('span', `reach ${pct(t.reach)}`), h('span', `swing +${pct(t.swing)}`), h('span', t.payoff.type === 'mate' ? `mate in ${t.payoff.mateIn}` : t.story.what))));
    }
    void start;
  }

  function add(t) {
    ed.checkpoint();
    const id = addTrapToOpening(ed.op, scannedAt, t);
    if (!id) { toast('Could not add that line', 'bad'); return; }
    ed.list.render();
    ed.dirty({});
    ed.goto(id);
    drawTagged();
    toast(`Added ${t.name}`, 'good');
  }

  return { el, update: () => { drawTagged(); } };
}
