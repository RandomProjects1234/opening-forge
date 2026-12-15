// Every user preference, with defaults. Saved in localStorage; pages listen
// for changes through onSettings().
import { local } from './store.js';

export const DEFAULTS = {
  // appearance
  uiTheme: 'midnight', accent: '', fontSize: 14, font: 'system', radius: 14, sideCollapsed: false, reduceMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, confetti: true,
  // board
  boardTheme: 'brown', boardLight: '#f0d9b5', boardDark: '#b58863', pieceSet: 'cburnett', boardSize: 640,
  coords: 'inside', animation: 200, showDests: true, highlightLast: true, highlightCheck: true, lastColor: '', blindfold: false,
  evalBar: true, boardBadges: true, autoFlip: true, rookCastle: true, drawOnBoard: true,
  // notation
  notation: 'san', moveList: 'columns', showComments: true, listBadges: true,
  // sound
  sound: true, volume: 0.55, soundStyle: 'wood',
  // engine
  engineOn: true, engineDepth: 22, engineLines: 3, engineWorkers: 2, engineHash: 32, engineArrows: true, batchDepth: 16,
  // humans
  band: 2, humanSource: 'auto', lichessToken: '', useExplorer: false, explorerSpeeds: 'blitz,rapid,classical', prior: 10,
  // grading
  classify: true, brilliant: 'strict', bookFromTree: true,
  // traps
  trapMinFall: 0.06, trapMinDrop: 0.15, trapMaxLen: 9, trapRisk: 'spicy', trapDepth: 14, trapScanPlies: 14,
  // trainer
  intervals: [0.17, 1, 3, 7, 21, 60, 150], newPerSession: 12, opponentDelay: 450, learnArrows: true, hintAfter: 2,
  strictMain: false, autoNext: true, trainOpponentNotes: true, sparringBand: 2, sparringBookOnly: false,
  // keys
  keys: { next: 'ArrowRight', prev: 'ArrowLeft', first: 'ArrowUp', last: 'ArrowDown', flip: 'f', engine: 'e', best: ' ', comment: 'c', del: 'Delete', hint: 'h', train: 't' },
};

const listeners = new Set();
const saved = local.get('settings', {});
export const settings = { ...structuredClone(DEFAULTS), ...saved, keys: { ...DEFAULTS.keys, ...(saved.keys || {}) } };

export function setSetting(k, v) {
  settings[k] = v;
  local.set('settings', settings);
  for (const fn of listeners) fn(k, v);
}
export function setMany(obj) {
  Object.assign(settings, obj);
  local.set('settings', settings);
  for (const [k, v] of Object.entries(obj)) for (const fn of listeners) fn(k, v);
}
export function resetSettings() {
  for (const k of Object.keys(settings)) delete settings[k];
  Object.assign(settings, structuredClone(DEFAULTS));
  local.set('settings', settings);
  for (const fn of listeners) fn('*', null);
}
export function onSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); }
