// Board view: chessground (lichess-org/chessground, GPL-3.0) driven by our
// kernel for legal moves. Handles promotion, castling by dragging onto the
// rook, move badges, user arrows and engine arrows.
import { Chessground } from '../../vendor/chessground/chessground.min.js';
import { Board, uci, mvFrom, mvTo, mvPromo, isCastle, sqName, kindOf, colorOf, KING, PAWN, WHITE } from '../core/board.js';
import { settings } from '../settings.js';
import { h } from './dom.js';
import { pieceUrl } from './themes.js';
import { sound } from './sound.js';

export const CLS = {
  brilliant: { label: 'Brilliant', sym: '!!', color: '#1fc1b6' },
  great: { label: 'Great', sym: '!', color: '#5d9bd8' },
  best: { label: 'Best', sym: '★', color: '#7fba4c' },
  excellent: { label: 'Excellent', sym: '👍', color: '#8fc057' },
  good: { label: 'Good', sym: '✓', color: '#96af8b' },
  book: { label: 'Book', sym: '📖', color: '#a8865f' },
  forced: { label: 'Forced', sym: '→', color: '#8c93a6' },
  sacrifice: { label: 'Sacrifice', sym: '!?', color: '#c58af9' },
  inaccuracy: { label: 'Inaccuracy', sym: '?!', color: '#f2c04a' },
  mistake: { label: 'Mistake', sym: '?', color: '#e9922f' },
  miss: { label: 'Miss', sym: '✗', color: '#ef6b5f' },
  blunder: { label: 'Blunder', sym: '??', color: '#e0453c' },
  trap: { label: 'Trap', sym: '⚑', color: '#d9437a' },
  gambit: { label: 'Gambit', sym: 'G', color: '#e07b39' },
};

export function badgeSvgHtml(cls) {
  const c = CLS[cls];
  if (!c) return '';
  const sym = c.sym;
  const size = sym.length >= 2 && !/[^\x00-\x7f]/.test(sym) ? 50 : 56;
  return `<g transform="translate(64 -8) scale(.44)"><circle cx="50" cy="50" r="48" fill="${c.color}" stroke="rgba(0,0,0,.25)" stroke-width="3"/><text x="50" y="${50 + size * 0.36}" font-size="${size}" font-weight="900" font-family="Arial, 'Segoe UI Emoji', sans-serif" text-anchor="middle" fill="#fff">${sym}</text></g>`;
}

export function badgeEl(cls, title) {
  const c = CLS[cls];
  if (!c) return null;
  return h('span.cls.' + cls, { title: title || c.label }, c.sym);
}

/** Map of legal destinations for chessground from a kernel board. */
export function destsOf(board, rookCastle = settings.rookCastle) {
  const dests = new Map();
  for (const m of board.legalMoves()) {
    const from = sqName(mvFrom(m));
    if (!dests.has(from)) dests.set(from, []);
    const arr = dests.get(from);
    const to = sqName(mvTo(m));
    if (!arr.includes(to)) arr.push(to);
    if (isCastle(m) && rookCastle) {
      const rook = sqName((mvTo(m) & 7) === 6 ? mvFrom(m) + 3 : mvFrom(m) - 4);
      if (!arr.includes(rook)) arr.push(rook);
    }
  }
  return dests;
}

export class BoardView {
  /**
   * opts: {orientation, movable (bool or 'white'|'black'|'both'), onMove(uci, board), onShapes(shapes), viewOnly, coords, mini}
   */
  constructor(opts = {}) {
    this.opts = opts;
    this.el = h('div.board-box' + (opts.mini ? '.mini' : ''));
    this.cgEl = h('div');
    this.el.append(this.cgEl);
    this.board = Board.start();
    this.orientation = opts.orientation || 'white';
    this.userShapes = [];
    this.auto = { engine: [], badge: [], extra: [] };
    this.lastButton = -1;
    this.el.addEventListener('mousedown', (e) => { this.lastButton = e.button; }, true);
    this.el.addEventListener('touchstart', () => { this.lastButton = 0; }, { capture: true, passive: true });
    this.cg = Chessground(this.cgEl, this.config());
    this.lastUci = null;
    // chessground caches the board size: when it was built detached (0 x 0), arrows and
    // badges get NaN coordinates. Redraw whenever the box gets a real (new) size.
    this._w = 0;
    if (!opts.mini && typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => {
        const w = Math.round(this.el.getBoundingClientRect().width);
        if (w && w !== this._w) { this._w = w; this.cg.redrawAll(); this._drawShapes(); }
      });
      this._ro.observe(this.el);
    }
    if (settings.blindfold && !opts.mini) this.el.classList.add('blindfold');
  }

  config() {
    const o = this.opts;
    return {
      fen: this.board.fen().split(' ')[0],
      orientation: this.orientation,
      coordinates: o.mini ? false : settings.coords !== 'none',
      coordinatesOnSquares: settings.coords === 'all',
      viewOnly: !!o.viewOnly,
      animation: { enabled: settings.animation > 0, duration: settings.animation },
      highlight: { lastMove: settings.highlightLast, check: settings.highlightCheck },
      movable: { free: false, color: undefined, dests: new Map(), showDests: settings.showDests, rookCastle: settings.rookCastle, events: { after: (orig, dest) => this.userMove(orig, dest) } },
      premovable: { enabled: false },
      draggable: { enabled: !o.mini, showGhost: true },
      selectable: { enabled: !o.mini },
      drawable: {
        enabled: !o.mini && settings.drawOnBoard, visible: true, defaultSnapToValidMove: true, eraseOnMovablePieceClick: false,
        brushes: {
          green: { key: 'g', color: '#15781B', opacity: 1, lineWidth: 10 },
          red: { key: 'r', color: '#882020', opacity: 1, lineWidth: 10 },
          blue: { key: 'b', color: '#003088', opacity: 1, lineWidth: 10 },
          yellow: { key: 'y', color: '#e68f00', opacity: 1, lineWidth: 10 },
          orange: { key: 'o', color: '#e06a00', opacity: 1, lineWidth: 10 },
          engine: { key: 'e', color: '#3d7be3', opacity: 0.75, lineWidth: 11 },
          engine2: { key: 'e2', color: '#3d7be3', opacity: 0.42, lineWidth: 8 },
          human: { key: 'h', color: '#c2509b', opacity: 0.6, lineWidth: 9 },
          paleGreen: { key: 'pg', color: '#15781B', opacity: 0.45, lineWidth: 14 },
          trap: { key: 't', color: '#d9437a', opacity: 0.85, lineWidth: 10 },
        },
        onChange: (shapes) => {
          // a plain left click clears drawings in chessground; keep saved arrows unless the user right-clicked
          if (this.lastButton === 0 && !shapes.length && this.userShapes.length) { const keep = this.userShapes; setTimeout(() => this.cg.setShapes(keep)); return; }
          this.userShapes = shapes.map((x) => ({ orig: x.orig, dest: x.dest, brush: x.brush }));
          this.opts.onShapes?.(this.userShapes);
        },
      },
    };
  }

  refreshSettings() {
    this.cg.set({
      coordinates: this.opts.mini ? false : settings.coords !== 'none',
      coordinatesOnSquares: settings.coords === 'all',
      animation: { enabled: settings.animation > 0, duration: settings.animation },
      highlight: { lastMove: settings.highlightLast, check: settings.highlightCheck },
      movable: { showDests: settings.showDests, rookCastle: settings.rookCastle },
      drawable: { enabled: !this.opts.mini && settings.drawOnBoard },
    });
    this.el.classList.toggle('blindfold', !!settings.blindfold && !this.opts.mini);
    this.cg.redrawAll();
  }

  /** Show a position. lastUci highlights the move that led here. */
  setPosition(board, lastUci = null, opts = {}) {
    this.board = board.clone();
    this.lastUci = lastUci;
    const movable = this.opts.movable;
    let color;
    if (movable === true || movable === 'both') color = board.stm === WHITE ? 'white' : 'black';
    else if (movable === 'white' || movable === 'black') color = (board.stm === WHITE ? 'white' : 'black') === movable ? movable : undefined;
    this.cg.set({
      fen: board.fen().split(' ')[0],
      turnColor: board.stm === WHITE ? 'white' : 'black',
      lastMove: lastUci ? [lastUci.slice(0, 2), lastUci.slice(2, 4)] : undefined,
      check: settings.highlightCheck && board.inCheck() ? (board.stm === WHITE ? 'white' : 'black') : false,
      movable: { color, dests: color ? destsOf(board) : new Map() },
    });
    if (opts.shapes !== undefined) this.setUserShapes(opts.shapes);
  }

  setOrientation(o) { this.orientation = o; this.cg.set({ orientation: o }); }
  flip() { this.setOrientation(this.orientation === 'white' ? 'black' : 'white'); }
  setMovable(m) { this.opts.movable = m; this.setPosition(this.board, this.lastUci); }

  /** True once the board has a real size (shapes drawn before that get NaN coordinates). */
  _sized() {
    if (this._w || this.opts.mini) return true;
    if (!this.el.isConnected) return false;
    const w = Math.round(this.el.getBoundingClientRect().width);
    if (!w) return false;
    this._w = w;
    this.cg.redrawAll();
    return true;
  }
  // Shapes are drawn right away: chessground batches redraws into animation
  // frames, which never come while the tab is in the background.
  _now() { try { this.cg.state.dom.redrawNow(); } catch (e) { /* not mounted yet */ } }
  _drawShapes() {
    this.cg.setShapes(this.userShapes);
    this.cg.setAutoShapes([...this.auto.extra, ...this.auto.engine, ...this.auto.badge]);
    this._now();
  }
  setUserShapes(shapes) { this.userShapes = shapes || []; if (this._sized()) { this.cg.setShapes(this.userShapes); this._now(); } }
  setAuto(kind, shapes) { this.auto[kind] = shapes || []; if (this._sized()) { this.cg.setAutoShapes([...this.auto.extra, ...this.auto.engine, ...this.auto.badge]); this._now(); } }
  /** Classification badge on a square. */
  setBadge(square, cls) {
    if (!square || !cls || !settings.boardBadges || !CLS[cls]) this.setAuto('badge', []);
    else this.setAuto('badge', [{ orig: square, customSvg: { html: badgeSvgHtml(cls) } }]);
  }

  userMove(orig, dest) {
    const b = this.board;
    const from = sqToIdx(orig);
    let to = sqToIdx(dest);
    const p = b.sq[from];
    // dragging the king onto its own rook = castling
    if (p && kindOf(p) === KING && b.sq[to] && colorOf(b.sq[to]) === colorOf(p)) to = to > from ? from + 2 : from - 2;
    const cands = b.legalMoves().filter((m) => mvFrom(m) === from && mvTo(m) === to);
    if (!cands.length) { this.setPosition(b, this.lastUci); return; }
    if (cands.length > 1 && mvPromo(cands[0])) {
      this.askPromotion(colorOf(p) === WHITE ? 'white' : 'black', (role) => {
        const pick = cands.find((m) => mvPromo(m) === role);
        if (!pick) { this.setPosition(b, this.lastUci); return; }
        this.finish(pick);
      });
      return;
    }
    this.finish(cands[0]);
  }

  finish(m) {
    const before = this.board;
    const u = uci(m);
    sound.forMove(before, m);
    this.opts.onMove?.(u, m, before);
  }

  askPromotion(color, cb) {
    const roles = [[5, 'queen'], [2, 'knight'], [4, 'rook'], [3, 'bishop']];
    const box = h('div.promo-pick', h('div.opts', roles.map(([r, name]) => h('button', {
      title: name, style: { backgroundImage: `url("${pieceUrl(settings.pieceSet, color, name)}")` },
      onclick: (e) => { e.stopPropagation(); box.remove(); cb(r); },
    }))));
    box.addEventListener('click', () => { box.remove(); this.setPosition(this.board, this.lastUci); });
    this.el.append(box);
  }

  /** Play a move programmatically with animation (board must already be at the position before). */
  animateMove(u) {
    this.cg.move(u.slice(0, 2), u.slice(2, 4));
  }

  flash(kind) {
    this.el.classList.remove('flash-good', 'flash-bad');
    void this.el.offsetWidth;
    this.el.classList.add(kind === 'good' ? 'flash-good' : 'flash-bad');
  }

  /** Highlight squares with classes (e.g. {e4: 'hint'}). */
  highlight(map) { this.cg.set({ highlight: { custom: new Map(Object.entries(map || {})) } }); }

  destroy() { this._ro?.disconnect(); this.cg.destroy(); this.el.remove(); }
}

const sqToIdx = (k) => (k.charCodeAt(1) - 49) * 8 + (k.charCodeAt(0) - 97);

/** Static mini board (no chessground): fast thumbnails for cards. */
export function miniBoard(fen, orientation = 'white', lastUci = null) {
  const el = h('div.mini-board');
  const rows = fen.split(' ')[0].split('/');
  const flip = orientation === 'black';
  rows.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += +ch; continue; }
      const color = ch === ch.toUpperCase() ? 'white' : 'black';
      const role = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }[ch.toLowerCase()];
      const x = flip ? 7 - f : f, y = flip ? 7 - i : i;
      el.append(h('i', { style: { left: x * 12.5 + '%', top: y * 12.5 + '%', backgroundImage: `url("${pieceUrl(settings.pieceSet, color, role)}")` } }));
      f++;
    }
  });
  if (lastUci) {
    for (const sq of [lastUci.slice(0, 2), lastUci.slice(2, 4)]) {
      const fi = sq.charCodeAt(0) - 97, r = sq.charCodeAt(1) - 49;
      const x = flip ? 7 - fi : fi, y = flip ? r : 7 - r;
      el.prepend(h('i', { style: { left: x * 12.5 + '%', top: y * 12.5 + '%', background: 'var(--cg-last)' } }));
    }
  }
  return el;
}
