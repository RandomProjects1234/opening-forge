// First visit: load the user's own gambits as ready-made openings.
import { local } from '../store.js';
import { repo } from './repo.js';
import { parsePgn } from './pgn.js';

export const STARTERS = [
  { file: 'tom-pearly.pgn', color: '#e0b53a', tags: ['gambit', 'beginner'] },
  { file: 'reheated-liver.pgn', color: '#e0453c', tags: ['gambit', 'brilliant'] },
  { file: 'rook-crook.pgn', color: '#c58af9', tags: ['gambit', 'petrov'], name: 'Sac the Rook Crook Gambit' },
  { file: 'sauce.pgn', color: '#e07b39', tags: ['gambit', 'philidor'] },
];

export async function loadStarter(s) {
  const text = await fetch('data/starters/' + s.file).then((r) => r.text());
  const op = parsePgn(text, { source: 'starter' })[0];
  if (!op) return null;
  if (s.name) op.name = s.name;
  op.color = s.color;
  op.tags = s.tags;
  delete op.warnings; delete op.headers;
  return op;
}

export async function seedStarters(force = false) {
  if (!force && local.get('seeded', false)) return 0;
  const existing = await repo.list();
  if (existing.length && !force) { local.set('seeded', true); return 0; }
  let n = 0;
  for (const s of STARTERS) {
    try {
      const op = await loadStarter(s);
      if (op) { op.updated = Date.now() - n * 1000; await repo.save(op, { touch: false }); n++; }
    } catch (e) { console.warn('starter', s.file, e); }
  }
  local.set('seeded', true);
  return n;
}
