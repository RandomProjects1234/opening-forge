// Site themes, board themes (generated SVG, some with procedural textures) and
// piece sets (from the Lichess project, each with its own license: see Credits).
import { settings } from '../settings.js';

export const UI_THEMES = {
  midnight: { name: 'Midnight', vars: { bg: '#0b0f17', bg2: '#0f1522', panel: '#131a29', panel2: '#182033', raise: '#1e2740', fg: '#e8ecf6', fg2: '#a3acc2', fg3: '#6f7890', line: '#243049', line2: '#2f3d5c', accent: '#6b7cf0', accent2: '#9aa6fa' } },
  graphite: { name: 'Graphite', vars: { bg: '#121212', bg2: '#171717', panel: '#1c1c1d', panel2: '#232325', raise: '#2b2b2e', fg: '#ececec', fg2: '#a9a9ad', fg3: '#707075', line: '#2c2c30', line2: '#3a3a40', accent: '#2fb7a8', accent2: '#5fd3c6' } },
  daylight: { light: true, name: 'Daylight', vars: { bg: '#eef1f6', bg2: '#e6eaf1', panel: '#ffffff', panel2: '#f4f6fa', raise: '#e9edf4', fg: '#18202e', fg2: '#4d586d', fg3: '#8590a3', line: '#dde2eb', line2: '#cbd2de', accent: '#3d63dd', accent2: '#3d63dd' } },
  paper: { light: true, name: 'Paper', vars: { bg: '#f3ecdf', bg2: '#ece3d3', panel: '#fbf7ef', panel2: '#f4ede1', raise: '#ebe1cf', fg: '#2d241a', fg2: '#64563f', fg3: '#9b8a6d', line: '#e0d4bf', line2: '#cfbfa3', accent: '#9a5b2c', accent2: '#9a5b2c' } },
  forest: { name: 'Forest', vars: { bg: '#262421', bg2: '#21201d', panel: '#302e2b', panel2: '#3a3733', raise: '#45423d', fg: '#f1efe9', fg2: '#bdb8ad', fg3: '#8a8478', line: '#3f3c37', line2: '#4e4a44', accent: '#81b64c', accent2: '#9fd16a' } },
  neon: { name: 'Neon', vars: { bg: '#07060d', bg2: '#0c0a16', panel: '#120f20', panel2: '#191530', raise: '#221c40', fg: '#f3f0ff', fg2: '#b3a9d6', fg3: '#7c71a6', line: '#2a2148', line2: '#3a2e63', accent: '#ff3fb4', accent2: '#3ff3ff' }, glow: 'drop-shadow(0 0 6px #ff3fb4)' },
  ocean: { name: 'Ocean', vars: { bg: '#06151c', bg2: '#081c25', panel: '#0c2430', panel2: '#102e3c', raise: '#153a4b', fg: '#e5f6fb', fg2: '#9cc4cf', fg3: '#638b96', line: '#173a48', line2: '#21505f', accent: '#1fb5d8', accent2: '#6ad7ef' } },
  ember: { name: 'Ember', vars: { bg: '#140d0a', bg2: '#1a110d', panel: '#211612', panel2: '#2a1c16', raise: '#35231c', fg: '#fbeee6', fg2: '#cfb2a2', fg3: '#927565', line: '#38251d', line2: '#4a3127', accent: '#ff7a2f', accent2: '#ffa066' } },
  royal: { name: 'Royal', vars: { bg: '#100b1c', bg2: '#140e24', panel: '#1a132e', panel2: '#22193b', raise: '#2b2049', fg: '#f4effd', fg2: '#bbaedb', fg3: '#8475a8', line: '#2e2350', line2: '#3d2f68', accent: '#e0b53a', accent2: '#f0cd6a' } },
  rose: { light: true, name: 'Rose', vars: { bg: '#fbf1f3', bg2: '#f6e6ea', panel: '#ffffff', panel2: '#fdf5f7', raise: '#f6e3e8', fg: '#2c1820', fg2: '#6e4a57', fg3: '#a7838f', line: '#f0dbe1', line2: '#e4c6cf', accent: '#d6336c', accent2: '#d6336c' } },
  contrast: { name: 'High contrast', vars: { bg: '#000000', bg2: '#000000', panel: '#0a0a0a', panel2: '#141414', raise: '#1f1f1f', fg: '#ffffff', fg2: '#e0e0e0', fg3: '#b0b0b0', line: '#5a5a5a', line2: '#8a8a8a', accent: '#ffd400', accent2: '#ffd400' } },
};

export const FONTS = {
  system: '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Nunito", "Varela Round", "Segoe UI", system-ui, sans-serif',
  serif: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif',
  mono: '"Cascadia Code", "JetBrains Mono", Consolas, ui-monospace, monospace',
  humanist: 'Candara, Calibri, "Gill Sans", "Trebuchet MS", sans-serif',
};

// light, dark, optional texture, highlight color for the last move
export const BOARD_THEMES = {
  brown: { name: 'Classic brown', light: '#f0d9b5', dark: '#b58863' },
  green: { name: 'Tournament green', light: '#eeeed2', dark: '#769656', last: 'rgba(246, 246, 105, .5)' },
  blue: { name: 'Blue', light: '#dee3e6', dark: '#8ca2ad' },
  periwinkle: { name: 'Periwinkle', light: '#e3e6fb', dark: '#7c8be0', last: 'rgba(255, 214, 90, .5)' },
  purple: { name: 'Purple', light: '#ece6f7', dark: '#8a6fb8' },
  ice: { name: 'Ice', light: '#eaf6fb', dark: '#88b5cc' },
  coral: { name: 'Coral', light: '#f9e4dc', dark: '#e07a5f' },
  slate: { name: 'Slate', light: '#c9ccd3', dark: '#5f6676', last: 'rgba(107, 186, 255, .45)' },
  olive: { name: 'Olive', light: '#e6e2c3', dark: '#8f9561' },
  sand: { name: 'Sand', light: '#f5ead1', dark: '#d4a76a' },
  pink: { name: 'Bubblegum', light: '#fde7f1', dark: '#e78fb3' },
  night: { name: 'Night', light: '#5d6b80', dark: '#2f3949', last: 'rgba(107, 124, 240, .55)' },
  wood: { name: 'Oak wood', light: '#e8c99b', dark: '#a8713f', texture: 'wood' },
  walnut: { name: 'Walnut', light: '#d2a879', dark: '#6e4426', texture: 'wood' },
  marble: { name: 'Marble', light: '#eceae6', dark: '#8f9a9f', texture: 'marble' },
  greenmarble: { name: 'Green marble', light: '#dfe7df', dark: '#4f7a62', texture: 'marble' },
  paper: { name: 'Paper', light: '#f4efe4', dark: '#b9a98a', texture: 'paper' },
  stone: { name: 'Stone', light: '#b9b6ad', dark: '#6d6a62', texture: 'paper' },
  neon: { name: 'Neon grid', light: '#1b1431', dark: '#0b0818', texture: 'grid', last: 'rgba(255, 63, 180, .45)', coordLight: '#ff9adf', coordDark: '#53f3ff' },
  custom: { name: 'Custom colors', light: null, dark: null },
};

// file prefix and extension per piece set; license text shown on the Credits page
export const PIECE_SETS = {
  cburnett: { name: 'CBurnett', by: 'Colin M.L. Burnett', license: 'GPLv2+' },
  merida: { name: 'Merida', by: 'Armando Hernandez Marroquin', license: 'GPLv2+' },
  maestro: { name: 'Maestro', by: 'sadsnake1', license: 'CC BY-NC-SA 4.0' },
  california: { name: 'California', by: 'Jerry S.', license: 'CC BY-NC-SA 4.0' },
  staunty: { name: 'Staunty', by: 'sadsnake1', license: 'CC BY-NC-SA 4.0' },
  cardinal: { name: 'Cardinal', by: 'sadsnake1', license: 'CC BY-NC-SA 4.0' },
  tatiana: { name: 'Tatiana', by: 'sadsnake1', license: 'CC BY-NC-SA 4.0' },
  gioco: { name: 'Gioco', by: 'sadsnake1', license: 'CC BY-NC-SA 4.0' },
  fresca: { name: 'Fresca', by: 'sadsnake1', license: 'CC BY-NC-SA 4.0' },
  icpieces: { name: 'IC Pieces', by: 'sadsnake1', license: 'CC BY-NC-SA 4.0' },
  dubrovny: { name: 'Dubrovny', by: 'sadsnake1', license: 'CC BY-NC-SA 4.0' },
  chessnut: { name: 'Chessnut', by: 'Alexis Luengas', license: 'Apache 2.0' },
  fantasy: { name: 'Fantasy', by: 'Maurizio Monge', license: 'MIT' },
  spatial: { name: 'Spatial', by: 'Maurizio Monge', license: 'MIT' },
  celtic: { name: 'Celtic', by: 'Maurizio Monge', license: 'MIT' },
  mpchess: { name: 'MPChess', by: 'Maxime Chupin', license: 'GPLv3+' },
  'kiwen-suwi': { name: 'Kiwen-suwi', by: 'neverRare', license: 'CC BY 4.0' },
  rhosgfx: { name: 'RhosGFX', by: 'RhosGFX', license: 'CC0 1.0' },
  totoy: { name: 'Totoy', by: 'Kosal Sen', license: 'CC BY 4.0' },
  papercut: { name: 'Papercut', by: 'Nikolay Anzarov', license: 'CC BY 4.0' },
  horsey: { name: 'Horsey', by: 'cham, michael1241', license: 'CC BY-NC-SA 4.0' },
  anarcandy: { name: 'Anarcandy', by: 'caderek', license: 'CC BY-NC-SA 4.0' },
  caliente: { name: 'Caliente', by: 'avi', license: 'CC BY-NC-SA 4.0' },
  cooke: { name: 'Cooke', by: 'fejfar', license: 'CC BY-NC-SA 4.0' },
  monarchy: { name: 'Monarchy', by: 'slither77', license: 'CC BY-NC-SA 4.0', ext: 'webp' },
  shapes: { name: 'Shapes', by: 'flugsio', license: 'CC BY-SA 4.0' },
};

export const pieceUrl = (set, color, role) => {
  const ps = PIECE_SETS[set] || PIECE_SETS.cburnett;
  const letter = { pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' }[role] || role;
  return `pieces/${PIECE_SETS[set] ? set : 'cburnett'}/${color === 'white' || color === 'w' ? 'w' : 'b'}${letter}.${ps.ext || 'svg'}`;
};

function squaresPath() {
  let d = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if ((r + f) % 2 === 1) d += `M${f} ${r}h1v1h-1z`;
  return d;
}

/** Board background as an SVG data URL (8x8 squares, optional texture). */
export function boardSvg(light, dark, texture) {
  let defs = '', overlay = '';
  if (texture === 'wood') {
    defs = `<filter id="t" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".035 .9" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 .25  0 0 0 0 .13  0 0 0 0 .04  0 0 0 .9 -.25"/></filter>`;
    overlay = `<rect width="8" height="8" filter="url(#t)" opacity=".55"/>`;
  } else if (texture === 'marble') {
    defs = `<filter id="t" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency=".22" numOctaves="4" seed="3"/><feColorMatrix values="0 0 0 0 .1  0 0 0 0 .1  0 0 0 0 .12  -1.3 0 0 0 .9"/></filter>`;
    overlay = `<rect width="8" height="8" filter="url(#t)" opacity=".28"/>`;
  } else if (texture === 'paper') {
    defs = `<filter id="t" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="2.4" numOctaves="2" seed="5"/><feColorMatrix values="0 0 0 0 .2  0 0 0 0 .16  0 0 0 0 .1  0 0 0 .7 -.2"/></filter>`;
    overlay = `<rect width="8" height="8" filter="url(#t)" opacity=".35"/>`;
  } else if (texture === 'grid') {
    overlay = `<path d="${Array.from({ length: 9 }, (_, i) => `M${i} 0V8M0 ${i}H8`).join('')}" stroke="#ff3fb4" stroke-width=".035" opacity=".7"/><path d="${Array.from({ length: 9 }, (_, i) => `M${i} 0V8M0 ${i}H8`).join('')}" stroke="#53f3ff" stroke-width=".012" opacity=".9"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="800" height="800" preserveAspectRatio="none"><defs>${defs}</defs><rect width="8" height="8" fill="${light}"/><path d="${squaresPath()}" fill="${dark}" shape-rendering="crispEdges"/>${overlay}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export function boardColors(s = settings) {
  const t = BOARD_THEMES[s.boardTheme] || BOARD_THEMES.brown;
  if (s.boardTheme === 'custom') return { light: s.boardLight, dark: s.boardDark, texture: null };
  return t;
}

let styleEl = null;
/** Settings that change how the app looks; other settings changes skip applyTheme(). Keep in step with what applyTheme reads. */
export const THEME_KEYS = new Set(['uiTheme', 'accent', 'font', 'fontSize', 'radius', 'boardSize', 'reduceMotion', 'coords', 'boardTheme', 'boardLight', 'boardDark', 'lastColor', 'pieceSet', 'sideCollapsed', '*']);

/** Apply the UI theme, fonts, board and pieces to the whole document. */
export function applyTheme(s = settings) {
  const t = UI_THEMES[s.uiTheme] || UI_THEMES.midnight;
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(t.vars)) root.setProperty('--' + k, v);
  const accent = s.accent || t.vars.accent;
  root.setProperty('--accent', accent);
  root.setProperty('--accent2', s.accent ? s.accent : t.vars.accent2);
  root.setProperty('--accent-soft', hexA(accent, t.light ? 0.14 : 0.18));
  root.setProperty('--accent-fg', contrastFg(accent));
  root.setProperty('--glow', t.glow || 'none');
  root.setProperty('--font', FONTS[s.font] || FONTS.system);
  root.setProperty('--fs', (s.fontSize || 14) + 'px');
  root.setProperty('--radius', (s.radius ?? 14) + 'px');
  root.setProperty('--radius-s', Math.round((s.radius ?? 14) * 0.65) + 'px');
  root.setProperty('--board-max', `${s.boardSize || 640}px`); // css/app.css fits the board to the screen
  document.documentElement.style.colorScheme = t.light ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.vars.bg); // browser and installed-app title bar
  document.body.classList.toggle('light', !!t.light);
  document.body.classList.toggle('side-collapsed', !!s.sideCollapsed);
  document.body.classList.toggle('reduce-motion', !!s.reduceMotion);
  document.body.classList.toggle('coords-outside', s.coords === 'outside');
  const bt = boardColors(s);
  const bth = BOARD_THEMES[s.boardTheme] || {};
  root.setProperty('--coord-light', bth.coordLight || bt.light);
  root.setProperty('--coord-dark', bth.coordDark || bt.dark);
  root.setProperty('--cg-last', s.lastColor || bth.last || 'rgba(155, 199, 0, .41)');
  root.setProperty('--mini-board-bg', boardSvg(bt.light, bt.dark, bt.texture));
  root.setProperty('--board-dark', bt.dark);
  if (!styleEl) { styleEl = document.createElement('style'); styleEl.id = 'of-board-style'; document.head.append(styleEl); }
  const pieces = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'].flatMap((r) => ['white', 'black'].map((c) => `.cg-wrap piece.${r}.${c}{background-image:url("${pieceUrl(s.pieceSet, c, r)}")}`)).join('\n');
  styleEl.textContent = `cg-board{background-image:${boardSvg(bt.light, bt.dark, bt.texture)};background-color:${bt.dark}}\n${pieces}`;
}

function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(107, 124, 240, ${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
function contrastFg(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? '#111' : '#fff';
}
