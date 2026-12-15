// Credits: every library, engine, dataset and piece set this site stands on,
// with its authors and license.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { PIECE_SETS, pieceUrl } from '../ui/themes.js';
import { human } from '../human/human.js';
import { ready } from '../state.js';
import { fmtN } from '../ui/dom.js';

const PARTS = [
  {
    name: 'Stockfish 19', what: 'The chess engine behind every evaluation, move grade, trap and gambit. Runs on your own computer as WebAssembly (the "lite" single-threaded build).',
    by: 'The Stockfish developers', license: 'GPL-3.0', links: [['stockfishchess.org', 'https://stockfishchess.org'], ['Source', 'https://github.com/official-stockfish/Stockfish']],
  },
  {
    name: 'stockfish.js', what: 'The WebAssembly build of Stockfish 19 that runs in the browser.',
    by: 'Nathan Rugg and contributors', license: 'GPL-3.0', links: [['Source', 'https://github.com/nmrugg/stockfish.js']],
  },
  {
    name: 'Chessground 10.5', what: 'The board: drag and drop, arrows, highlights and animation.',
    by: 'Thibault Duplessis and the Lichess contributors', license: 'GPL-3.0-or-later', links: [['Source', 'https://github.com/lichess-org/chessground']],
  },
  {
    name: 'chess.js 1.4', what: 'A trusted reference used to test Opening Forge\'s own move generator (millions of positions must match exactly).',
    by: 'Jeff Hlywa and contributors', license: 'BSD-2-Clause', links: [['Source', 'https://github.com/jhlywa/chess.js']],
  },
  {
    name: 'Lichess chess-openings', what: 'The 3,865 named openings with ECO codes used for names, "book" moves and the Library.',
    by: 'The Lichess community', license: 'CC0 1.0 (public domain)', links: [['Source', 'https://github.com/lichess-org/chess-openings']],
  },
  {
    name: 'Lichess open database', what: 'The real games behind every "how often people play this": a month of rated games, counted by rating band, plus the small human move model trained on them.',
    by: 'Lichess.org and its players', license: 'CC0 1.0 (public domain)', links: [['database.lichess.org', 'https://database.lichess.org']], stat: true,
  },
  {
    name: 'Gambiteer', what: 'The gambit generator (Gambit Forge), the 43 hand-written lessons in the Library, the move explanations and the name generator are ported from Gambiteer, the desktop gambit forge this site grew out of.',
    by: 'Opening Forge\'s own author', license: 'Same license as this site', links: [],
  },
  {
    name: 'Lichess APIs and Chess.com PubAPI', what: 'Scouting downloads public games straight from Lichess (api/games/user) and Chess.com (the public data API). The live explorer uses the Lichess opening explorer with your own token.',
    by: 'Lichess.org, Chess.com', license: 'Their terms of service', links: [['Lichess API', 'https://lichess.org/api'], ['Chess.com PubAPI', 'https://www.chess.com/news/view/published-data-api']],
  },
];

export async function render(view) {
  const page = h('div.page');
  view.append(page);
  page.append(
    h('div.page-head', h('div.grow', h('h1', 'Credits'), h('div.sub', 'Opening Forge is free software built on the shoulders of these projects. Thank you to everyone behind them.'))),
    h('div.grid.credit-grid', PARTS.map((p) => {
      const stat = p.stat ? h('div.small.dim') : null;
      if (stat) ready.human.then(() => { stat.textContent = human.meta ? `Bundled here: ${fmtN(human.meta.games)} games (${human.meta.file || 'Lichess'}), ${fmtN(human.meta.positions)} positions.` : ''; });
      return h('div.card.credit',
        h('div.row', { style: { gap: '8px' } }, h('h3', { style: { margin: 0 } }, p.name), h('div.spacer'), h('span.chip.accent', p.license)),
        h('p.small', { style: { margin: '6px 0' } }, p.what),
        h('div.small.dim', 'By ' + p.by),
        stat,
        p.links.length ? h('div.row.wrap', { style: { gap: '10px', marginTop: '6px' } }, p.links.map(([t, u]) => h('a.small', { href: u, target: '_blank', rel: 'noopener noreferrer' }, t, ' ↗'))) : null);
    })),
    h('h2', { style: { marginTop: '28px' } }, 'Piece sets'),
    h('p.small.muted', 'From the Lichess project (lichess-org/lila). Each set keeps its own license. Sets marked NC may not be used commercially.'),
    h('div.grid.piece-credits', Object.entries(PIECE_SETS).map(([k, p]) => h('div.piece-credit',
      h('div.row', { style: { gap: '2px' } }, h('img', { src: pieceUrl(k, 'white', 'king'), alt: '', loading: 'lazy' }), h('img', { src: pieceUrl(k, 'black', 'knight'), alt: '', loading: 'lazy' })),
      h('div.col', { style: { gap: '1px', minWidth: 0 } }, h('b', p.name), h('span.small.dim.ellipsis', p.by), h('span.small', p.license))))),
    h('h2', { style: { marginTop: '28px' } }, 'Made here'),
    h('div.card', h('ul.ideas', { style: { margin: 0 } },
      h('li', 'Move generator, PGN reader and writer, trap finder, spaced-repetition trainer, move grading and the human move model: written for Opening Forge.'),
      h('li', 'Board themes and textures are generated as SVG in the browser; sounds are synthesised with the Web Audio API.'),
      h('li', 'Icons are drawn for this site. Fonts are the ones already on your computer.'))),
    h('h2', { style: { marginTop: '28px' } }, 'License'),
    h('div.card', h('p', { style: { margin: 0 } }, 'Because it includes Chessground and Stockfish, Opening Forge is distributed under the ', h('b', 'GNU General Public License v3.0 or later'), '. You may use, study, share and change it; if you share a changed version, share its source under the same license.'),
      h('p', { style: { margin: '10px 0 0' } }, 'Source code: ', h('a', { href: 'https://github.com/RandomProjects1234/opening-forge', target: '_blank', rel: 'noopener' }, 'github.com/RandomProjects1234/opening-forge')),
      h('div.row', { style: { gap: '8px', marginTop: '10px' } }, icon('heart', 'tiny'), h('span.small.dim', 'Your openings, progress and settings never leave your browser unless you export them.'))));
}
