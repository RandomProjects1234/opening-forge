// Converts Gambiteer's hand-written library (src/library/data.rs) into
// data/library.json, checking every move with our own move generator.
// Usage: node tools/build-library.mjs [path/to/data.rs]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Board } from '../js/core/board.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = process.argv[2] || path.join(here, '../../gambiteer/src/library/data.rs');
const text = fs.readFileSync(src, 'utf8');

const str = (body, key) => { const m = new RegExp(`\\b${key}:\\s*"([^"]*)"`).exec(body); return m ? m[1] : ''; };
const list = (body, key) => {
  const m = new RegExp(`\\b${key}:\\s*&\\[([\\s\\S]*?)\\],`).exec(body);
  return m ? [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]) : [];
};

// split into EntryDef blocks
const blocks = text.split(/EntryDef\s*\{/).slice(1);
const out = [];
let bad = 0;
for (const raw of blocks) {
  const linesAt = raw.indexOf('lines:');
  const head = linesAt >= 0 ? raw.slice(0, linesAt) : raw;
  const e = {
    id: str(head, 'id'), name: str(head, 'name'), eco: str(head, 'eco'),
    side: /side:\s*Black/.test(head) ? 'black' : 'white',
    gambit: /gambit:\s*true/.test(head), level: str(head, 'level'),
    tagline: str(head, 'tagline'), about: str(head, 'about'), ideas: list(head, 'ideas'),
    main: str(head, 'main'), lines: [],
  };
  if (linesAt >= 0) {
    for (const lm of raw.slice(linesAt).matchAll(/LineDef\s*\{([\s\S]*?)\n\s*\},/g)) {
      const b = lm[1];
      e.lines.push({ title: str(b, 'title'), kind: (/kind:\s*(\w+)/.exec(b) || [])[1]?.toLowerCase() || 'alternative', moves: str(b, 'moves') });
    }
  }
  for (const [label, mt] of [['main', e.main], ...e.lines.map((l) => [l.title, l.moves])]) {
    const err = check(mt);
    if (err) { bad++; console.error(`${e.name} / ${label}: ${err}`); }
  }
  out.push(e);
}

function check(movetext) {
  const b = Board.start();
  const clean = movetext.replace(/\{[^}]*\}/g, ' ').replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/).filter(Boolean);
  for (const t of clean) {
    const m = b.parseSan(t);
    if (!m) return `illegal or unreadable move "${t}"`;
    b.make(m);
  }
  return null;
}

fs.writeFileSync(path.join(here, '../data/library.json'), JSON.stringify({ source: 'Gambiteer', entries: out }));
console.log(`${out.length} entries, ${out.reduce((a, e) => a + 1 + e.lines.length, 0)} lines, ${bad} problems`);
