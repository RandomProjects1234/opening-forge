// Parse the starter PGNs, check legality, round-trip through the writer.
import fs from 'node:fs';
import { parsePgn, toPgn, lineText, toStudyChapters } from '../js/rep/pgn.js';
import { cardsOf } from '../js/rep/repertoire.js';
let bad = 0;
for (const f of fs.readdirSync('data/starters')) {
  const text = fs.readFileSync('data/starters/' + f, 'utf8');
  const ops = parsePgn(text);
  for (const op of ops) {
    const st = op.stats();
    console.log(f, '|', op.name, '|', op.side, '| moves', st.moves, 'lines', st.lines, 'depth', st.depth, 'cards', cardsOf(op).length, op.warnings.length ? 'WARN ' + op.warnings.join('; ') : '');
    if (op.warnings.length) bad++;
    const out = toPgn(op);
    const again = parsePgn(out)[0];
    const s2 = again.stats();
    if (s2.moves !== st.moves || s2.lines !== st.lines || again.warnings.length) { console.log('ROUND TRIP MISMATCH', st, s2, again.warnings); bad++; }
    // compare comments + nags + shapes node by node via line text
    const a = [], b = [];
    op.walk((n) => { if (n.id !== 'r') a.push(lineText(op, n.id) + '|' + n.comment + '|' + n.nags.join(',') + '|' + JSON.stringify(n.shapes)); });
    again.walk((n) => { if (n.id !== 'r') b.push(lineText(again, n.id) + '|' + n.comment + '|' + n.nags.join(',') + '|' + JSON.stringify(n.shapes)); });
    if (a.join('\n') !== b.join('\n')) { console.log('CONTENT MISMATCH in', f); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { console.log(' A', a[i]); console.log(' B', b[i]); break; } bad++; }
    if (f === 'reheated-liver.pgn') { console.log(out); console.log('chapters', toStudyChapters(op).length); }
  }
}
console.log(bad ? `${bad} PROBLEMS` : 'PGN OK');
