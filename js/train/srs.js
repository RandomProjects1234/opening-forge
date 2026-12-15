// Spaced repetition for repertoire moves (the chessreps / Rook Crook trainer
// idea): one card per position where it is your move; boxes with growing
// intervals; a wrong answer sends the card back to the first box.
import { db } from '../store.js';
import { settings } from '../settings.js';
import { repo } from '../rep/repo.js';
import { cardsOf } from '../rep/repertoire.js';

const DAY = 86400000;
const cache = new Map();

export async function getProgress(opId) {
  if (cache.has(opId)) return cache.get(opId);
  const p = (await db.get('progress', opId).catch(() => null)) || { cards: {}, log: [], best: 0 };
  p.cards ||= {}; p.log ||= [];
  cache.set(opId, p);
  return p;
}
export async function saveProgress(opId, p) { cache.set(opId, p); await db.put('progress', opId, p); }
export async function resetProgress(opId) { cache.delete(opId); await db.del('progress', opId); }

export const intervalsMs = () => (settings.intervals || [0.17, 1, 3, 7, 21, 60, 150]).map((d) => d * DAY);
export const maxBox = () => intervalsMs().length - 1;

/** Update a card record after an answer. Returns the new record. */
export function answer(rec, correct, now = Date.now()) {
  const iv = intervalsMs();
  const r = rec ? { ...rec } : { box: -1, seen: 0, right: 0, wrong: 0, lapses: 0, added: now };
  r.seen++;
  r.last = now;
  if (correct) {
    r.right++;
    r.box = Math.min(iv.length - 1, r.box + 1);
    r.due = now + iv[Math.max(0, r.box)];
  } else {
    r.wrong++;
    if (r.box > 0) r.lapses++;
    r.box = 0;
    r.due = now + 10 * 60000;
  }
  return r;
}

export function isDue(rec, now = Date.now()) { return !!rec && rec.box >= 0 && rec.due <= now; }

/** Summary of an opening's cards: {cards, due, fresh, learned, mastered, nextDue}. */
export async function summary(op, now = Date.now()) {
  const cards = cardsOf(op);
  const p = await getProgress(op.id);
  let due = 0, fresh = 0, learned = 0, mastered = 0, nextDue = Infinity;
  const boxes = new Array(maxBox() + 2).fill(0);
  for (const c of cards) {
    const r = p.cards[c.key];
    if (!r || r.box < 0) { fresh++; boxes[0]++; continue; }
    learned++;
    boxes[r.box + 1]++;
    if (r.box >= 4) mastered++;
    if (r.due <= now) due++; else nextDue = Math.min(nextDue, r.due);
  }
  return { cards, total: cards.length, due, fresh, learned, mastered, nextDue: nextDue === Infinity ? null : nextDue, boxes, progress: p };
}

export async function totalDue() {
  let n = 0;
  for (const op of await repo.list()) n += (await summary(op)).due;
  return n;
}

/** Lines (leaf paths) of an opening, each a list of node ids. */
export function linesOf(op) { return op.leaves().map((leaf) => op.path(leaf)).filter((p) => p.length); }

/**
 * Pick lines for a session. mode: 'review' (lines with due cards), 'learn' (lines with new cards),
 * 'drill' (everything, shuffled), 'traps' (lines tagged trap).
 */
export async function pickLines(op, mode, limit = 20) {
  const p = await getProgress(op.id);
  const now = Date.now();
  const lines = linesOf(op).filter((ids) => !ids.some((id) => op.node(id).tags?.includes('skip')));
  const cardAt = (id) => { const n = op.node(id); return op.isMine(id) ? op._board(n.parent).epd() : null; };
  const scored = lines.map((ids) => {
    let due = 0, fresh = 0, mine = 0;
    for (const id of ids) {
      const k = cardAt(id);
      if (!k) continue;
      mine++;
      const r = p.cards[k];
      if (!r || r.box < 0) fresh++; else if (r.due <= now) due++;
    }
    const trap = ids.some((id) => op.node(id).tags?.includes('trap'));
    return { ids, due, fresh, mine, trap };
  });
  let pick;
  if (mode === 'review') pick = scored.filter((l) => l.due > 0).sort((a, b) => b.due - a.due);
  else if (mode === 'learn') pick = scored.filter((l) => l.fresh > 0).sort((a, b) => a.ids.length - b.ids.length);
  else if (mode === 'traps') pick = scored.filter((l) => l.trap);
  else pick = scored.slice().sort(() => Math.random() - 0.5);
  if (mode === 'learn') {
    // respect the "new moves per session" budget
    let budget = settings.newPerSession || 12;
    const out = [];
    for (const l of pick) { if (budget <= 0) break; out.push(l); budget -= l.fresh; }
    return out;
  }
  return pick.slice(0, limit);
}

export function logSession(p, entry) {
  p.log.push({ t: Date.now(), ...entry });
  if (p.log.length > 400) p.log.splice(0, p.log.length - 400);
}

/** Days in a row with at least one training session (any opening). */
export async function streakDays() {
  const days = new Set();
  for (const op of await repo.list()) {
    const p = await getProgress(op.id);
    for (const e of p.log) days.add(new Date(e.t).toDateString());
  }
  let n = 0;
  const d = new Date();
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
