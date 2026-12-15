// Shared engines: one for the live analysis panel, a small pool for batch work
// (grading a whole repertoire, trap scans). Created lazily so pages that never
// need Stockfish never download it.
import { Engine, EnginePool } from './stockfish.js';
import { settings, onSettings } from '../settings.js';

let live = null, pool = null;

export function liveEngine() {
  if (!live || live.dead) live = new Engine({ hash: settings.engineHash });
  return live;
}
export function enginePool() {
  if (!pool) pool = new EnginePool(settings.engineWorkers, Math.max(16, Math.round(settings.engineHash / 2)));
  return pool;
}

onSettings((k) => {
  if (k === 'engineWorkers' && pool) pool.resize(settings.engineWorkers);
  if (k === 'engineHash') {
    if (live) { live.terminate(); live = null; }
    if (pool) { pool.cancelAll(); for (const e of pool.engines) e.terminate(); pool = null; }
  }
});
