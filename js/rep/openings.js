// Named openings from lichess-org/chess-openings (CC0): 3,865 lines with ECO
// codes, looked up by position hash so transpositions find their names too.
import { Board } from '../core/board.js';

let data = null;
let loading = null;

export function loadOpenings(url = 'data/openings.json') {
  if (!loading) loading = fetch(url).then((r) => r.json()).then((j) => { data = j; return j; }).catch((e) => { console.warn('openings unavailable', e); data = { entries: [], names: {}, tree: {} }; return data; });
  return loading;
}
export const openingsReady = () => !!data;

const entry = (i) => (i === undefined || i === null || !data ? null : { idx: i, eco: data.entries[i][0], name: data.entries[i][1], moves: data.entries[i][2] });

/** The exact name of this position, if it has one. */
export function nameAt(board) { return data ? entry(data.names[board.hashHex()]) : null; }
/** The deepest named line that passes through this position (it is "book"). */
export function bookAt(board) { return data ? entry(data.tree[board.hashHex()]) : null; }
export const isBook = (board) => !!(data && (data.names[board.hashHex()] !== undefined || data.tree[board.hashHex()] !== undefined));

/** Name for the end of a line: the deepest named position along it. */
export function nameForBoards(boards) {
  for (let i = boards.length - 1; i >= 0; i--) { const e = nameAt(boards[i]); if (e) return { ...e, at: i }; }
  return null;
}

export function allOpenings() { return data ? data.entries.map((_, i) => entry(i)) : []; }
export function openingByIndex(i) { return entry(i); }

/** Simple search over name, ECO and moves. */
export function searchOpenings(q, limit = 200) {
  if (!data) return [];
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < data.entries.length && out.length < limit; i++) {
    const [eco, name] = data.entries[i];
    const hay = (eco + ' ' + name).toLowerCase();
    if (words.every((w) => hay.includes(w))) out.push(entry(i));
  }
  return out;
}

/** Families: the part before the colon, with counts. */
export function families() {
  if (!data) return [];
  const m = new Map();
  for (const [eco, name] of data.entries) {
    const fam = name.split(':')[0];
    const f = m.get(fam) || { name: fam, count: 0, eco };
    f.count++;
    m.set(fam, f);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

/** Board after a named entry's moves. */
export function boardOfEntry(e, start = Board.start()) {
  const b = start.clone();
  for (const u of e.moves.split(' ')) { const m = b.parseUci(u); if (!m) break; b.make(m); }
  b._undo = [];
  return b;
}
