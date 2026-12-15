// A shared opening (#/share/<data>): preview it, then keep a copy.
import { h, clear, toast, download, plural } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { createLinePlayer } from '../ui/lineplayer.js';
import { readShare, safeName } from '../rep/export.js';
import { parsePgn, lineText } from '../rep/pgn.js';
import { repo } from '../rep/repo.js';
import { ready } from '../state.js';
import { Board } from '../core/board.js';

export async function render(view, { args }) {
  await ready.repo;
  const page = h('div.page');
  view.append(page);
  let pgn = '', op = null;
  try {
    if (!args[0]) throw new Error('This link has no opening in it.');
    pgn = await readShare(args[0]);
    op = parsePgn(pgn)[0];
    if (!op || !op.size) throw new Error('The link did not contain any moves.');
  } catch (e) {
    page.append(h('div.card.empty', icon('share'), h('h2', 'This share link does not work'), h('p.muted', 'It may have been cut off when it was copied. ' + (e?.message || '')), h('a.btn', { href: '#/' }, 'Go to my openings')));
    return;
  }
  delete op.warnings; delete op.headers;
  const stats = op.stats();
  const player = createLinePlayer({ orientation: op.side });
  const leaves = op.leaves();
  const lineList = h('div.list', { style: { maxHeight: '360px', overflowY: 'auto' } });
  const show = (leaf) => {
    const path = op.path(leaf);
    const notes = {}, arrows = {};
    path.forEach((id, i) => { const n = op.node(id); if (n.comment) notes[i + 1] = n.comment; if (n.shapes?.length) arrows[i + 1] = n.shapes; });
    player.load({ start: Board.fromFen(op.startFen), moves: path.map((id) => op.node(id).uci), notes, arrows, orientation: op.side, at: 0 });
    for (const it of lineList.children) it.classList.toggle('on', it.dataset.leaf === leaf);
  };
  for (const leaf of leaves.slice(0, 200)) lineList.append(h('div.item.small', { dataset: { leaf }, onclick: () => show(leaf) }, h('span.mono', lineText(op, leaf))));
  const nameIn = h('input', { type: 'text', value: op.name, style: { width: '100%' } });
  page.append(
    h('div.page-head', h('div.grow', h('h1', 'A shared opening'), h('div.sub', 'Someone sent you this opening. Look through it, then keep a copy in your openings.'))),
    h('div.lab-grid',
      h('div.col', { style: { gap: '14px' } },
        h('div.card.col', { style: { gap: '10px' } },
          h('label.field', 'Name', nameIn),
          h('div.row.wrap', { style: { gap: '6px' } },
            h('span.chip' + (op.side === 'white' ? '.side-white' : '.side-black'), op.side === 'white' ? '♔ White' : '♚ Black'),
            h('span.chip', plural(stats.moves, 'move')), h('span.chip', plural(stats.lines, 'line')), stats.traps ? h('span.chip.trap-chip', plural(stats.traps, 'trap')) : null, stats.comments ? h('span.chip', plural(stats.comments, 'note')) : null),
          op.about ? h('p.small.muted', { style: { margin: 0, whiteSpace: 'pre-line' } }, op.about) : null,
          h('div.row.wrap', { style: { gap: '8px' } },
            h('button.btn.primary', { onclick: async () => { op.name = nameIn.value.trim() || op.name; op.updated = op.created = Date.now(); await repo.save(op); toast(`"${op.name}" added to your openings`, 'good'); location.hash = `#/edit/${op.id}`; } }, icon('plus'), 'Add to my openings'),
            h('button.btn', { onclick: () => download(safeName(nameIn.value || op.name) + '.pgn', pgn, 'application/x-chess-pgn') }, icon('download'), 'Download PGN'))),
        h('div.card', h('h3', { style: { marginTop: 0 } }, 'Lines'), lineList)),
      h('div.sticky-col', h('div.card.lab-preview', player.el))));
  show(leaves[0]);
  return { destroy() { player.destroy(); }, onKey(e) { if (e.key === 'ArrowRight') player.go(player.ply + 1); else if (e.key === 'ArrowLeft') player.go(player.ply - 1); } };
}

