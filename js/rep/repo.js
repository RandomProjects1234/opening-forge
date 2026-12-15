// The user's openings, kept in IndexedDB with an in-memory copy.
import { db } from '../store.js';
import { Opening } from './repertoire.js';

const cache = new Map();
let loaded = null;
const listeners = new Set();
const timers = new Map();
// ids deleted this session: background saves (debounced edits, an editor
// closing) must not bring them back; an explicit save() still can
const removed = new Set();
const emit = () => { for (const fn of listeners) fn(); };

let lastWarn = 0;
function failed(e) {
  console.warn('save failed', e);
  if (Date.now() - lastWarn < 8000) return;
  lastWarn = Date.now();
  const why = e?.name === 'QuotaExceededError' ? 'the browser storage is full. Export a backup and delete old openings.' : (e?.message || 'storage is blocked (private window?)');
  import('../ui/dom.js').then(({ toast }) => toast('Could not save: ' + why, 'bad', 7000));
}

export const repo = {
  load() {
    if (!loaded) loaded = db.entries('openings').then((rows) => { for (const [k, v] of rows) { try { cache.set(k, Opening.fromJSON(v)); } catch (e) { console.warn('bad opening', k, e); } } }).catch((e) => console.warn('db unavailable', e));
    return loaded;
  },
  async list() { await this.load(); return [...cache.values()].sort((a, b) => (b.starred - a.starred) || b.updated - a.updated); },
  async get(id) { await this.load(); return cache.get(id) || null; },
  peek(id) { return cache.get(id) || null; },
  /** Save now. `touch: false` keeps the "last edited" time (for stars and other bookkeeping). */
  async save(op, { touch = true } = {}) {
    if (touch) op.updated = Date.now();
    removed.delete(op.id);
    cache.set(op.id, op);
    clearTimeout(timers.get(op.id)); timers.delete(op.id);
    try { await db.put('openings', op.id, op.toJSON()); } catch (e) { failed(e); throw e; }
    emit();
  },
  /** Debounced save for edits made while typing or playing through moves. */
  saveSoon(op, ms = 500) {
    if (removed.has(op.id)) return;
    cache.set(op.id, op);
    clearTimeout(timers.get(op.id));
    timers.set(op.id, setTimeout(() => {
      timers.delete(op.id);
      if (removed.has(op.id)) return;
      db.put('openings', op.id, op.toJSON()).then(emit, failed);
    }, ms));
  },
  async flush() {
    for (const [id, t] of [...timers]) {
      clearTimeout(t); timers.delete(id);
      const op = cache.get(id);
      if (op && !removed.has(id)) await db.put('openings', id, op.toJSON()).catch(failed);
    }
  },
  async remove(id) {
    removed.add(id);
    cache.delete(id);
    clearTimeout(timers.get(id)); timers.delete(id);
    await db.del('openings', id);
    await db.del('progress', id).catch(() => {});
    emit();
  },
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

addEventListener('pagehide', () => { repo.flush(); });
