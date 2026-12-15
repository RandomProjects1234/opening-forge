// Builds data/openings.json from the Lichess chess-openings TSVs (CC0).
// Output: { entries: [[eco, name, "e2e4 e7e5 ..."]], names: {key: entryIndex},
//           tree: {key: deepestEntryIndex} } where key = 16-hex position hash.
// Run: node tools/build-openings.mjs
import fs from 'node:fs';
import path from 'node:path';
import { Board, uci, splitMovetext } from '../js/core/board.js';

const dir = path.resolve('data/openings');
const entries = [];
const names = {};
const tree = {};
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const lines = fs.readFileSync(path.join(dir, f + '.tsv'), 'utf8').split(/\r?\n/).slice(1);
  for (const line of lines) {
    if (!line.trim()) continue;
    const [eco, name, pgn] = line.split('\t');
    const b = Board.start();
    const ucis = [];
    for (const tok of splitMovetext(pgn)) {
      const m = b.parseSan(tok);
      if (!m) throw new Error(`bad move ${tok} in ${name}`);
      ucis.push(uci(m));
      b.make(m);
    }
    const idx = entries.length;
    entries.push([eco, name, ucis.join(' ')]);
    names[b.hashHex()] = idx;
  }
}
// every position along every named line, labelled with the deepest named line through it
entries.forEach(([, , line], idx) => {
  const b = Board.start();
  for (const u of line.split(' ')) {
    b.make(b.parseUci(u));
    const k = b.hashHex();
    const cur = tree[k];
    if (cur === undefined || entries[cur][2].split(' ').length > line.split(' ').length) tree[k] = names[k] ?? idx;
  }
});
fs.writeFileSync('data/openings.json', JSON.stringify({ source: 'lichess-org/chess-openings (CC0)', entries, names, tree }));
console.log(`${entries.length} openings, ${Object.keys(names).length} named positions, ${Object.keys(tree).length} positions in the tree`);
