// Opening Forge chess kernel: a fast mailbox board shared by the browser, the
// Web Workers and the Node build tools. Ported from Gambiteer's Rust kernel
// (chess/mod.rs) and kept API-compatible where the analysis code needs it.
//
// Squares: a1 = 0 ... h1 = 7 ... a8 = 56 ... h8 = 63.
// Pieces:  color * 8 + kind, kind 1..6 (P N B R Q K); 0 = empty.
// Moves:   small ints: from | to << 6 | promo << 12 | flags << 15.

export const WHITE = 0, BLACK = 1;
export const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
export const KINDS = [PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING];
/** Material values for gambit accounting (pawn = 100). */
export const VALUE = [0, 100, 300, 300, 500, 900, 0];
/** Values used by static exchange evaluation. */
export const SEE_VALUE = [0, 100, 320, 330, 500, 950, 20000];
export const KIND_NAME = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
export const KIND_LETTER = ' PNBRQK';
export const COLOR_NAME = ['White', 'Black'];
export const CASTLE_WK = 1, CASTLE_WQ = 2, CASTLE_BK = 4, CASTLE_BQ = 8;
export const F_CAPTURE = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8;
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const mvFrom = (m) => m & 63;
export const mvTo = (m) => (m >> 6) & 63;
export const mvPromo = (m) => (m >> 12) & 7;
export const mvFlags = (m) => (m >> 15) & 15;
export const isCapture = (m) => ((m >> 15) & F_CAPTURE) !== 0;
export const isEp = (m) => ((m >> 15) & F_EP) !== 0;
export const isCastle = (m) => ((m >> 15) & F_CASTLE) !== 0;
export const encode = (from, to, promo = 0, flags = 0) => from | (to << 6) | (promo << 12) | (flags << 15);
/** Same move ignoring flags (flags are derived from the position). */
export const sameMove = (a, b) => (a & 0x7fff) === (b & 0x7fff);

export const fileOf = (s) => s & 7;
export const rankOf = (s) => s >> 3;
export const makeSq = (f, r) => r * 8 + f;
export const colorOf = (p) => p >> 3;
export const kindOf = (p) => p & 7;
export const makePiece = (c, k) => c * 8 + k;
const FILES = 'abcdefgh';
export const sqName = (s) => FILES[s & 7] + ((s >> 3) + 1);
export function parseSq(t) {
  if (!t || t.length < 2) return -1;
  const f = t.charCodeAt(0) - 97, r = t.charCodeAt(1) - 49;
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1;
}
export function uci(m) {
  const p = mvPromo(m);
  return sqName(mvFrom(m)) + sqName(mvTo(m)) + (p ? ' pnbrqk'[p] : '');
}

// ------------------------------------------------------------------ tables

const KNIGHT_ATT = [], KING_ATT = [];
/** RAYS[d][s]: squares from s outward in direction d (0-3 rook, 4-7 bishop). */
const RAYS = [];
const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export const ROOK_D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const BISHOP_D = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
(function init() {
  for (let s = 0; s < 64; s++) {
    const f = s & 7, r = s >> 3;
    const kn = [], kg = [];
    for (const [df, dr] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) {
      const nf = f + df, nr = r + dr;
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) kn.push(nr * 8 + nf);
    }
    for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
      if (!df && !dr) continue;
      const nf = f + df, nr = r + dr;
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) kg.push(nr * 8 + nf);
    }
    KNIGHT_ATT.push(kn); KING_ATT.push(kg);
  }
  for (let d = 0; d < 8; d++) {
    RAYS.push([]);
    const [df, dr] = DIRS[d];
    for (let s = 0; s < 64; s++) {
      const out = [];
      let f = (s & 7) + df, r = (s >> 3) + dr;
      while (f >= 0 && f < 8 && r >= 0 && r < 8) { out.push(r * 8 + f); f += df; r += dr; }
      RAYS[d].push(out);
    }
  }
})();
export { KNIGHT_ATT, KING_ATT, RAYS };

// Zobrist keys: two 32-bit halves, from a fixed-seed generator so every copy of
// the kernel (browser, worker, Node build tools) hashes positions identically.
const Z = (() => {
  let x = 0x9e3779b9 | 0, y = 0x243f6a88 | 0, z = 0xb7e15162 | 0, w = 0x7f4a7c15 | 0;
  const next = () => { const t = x ^ (x << 11); x = y; y = z; z = w; w = (w ^ (w >>> 19) ^ t ^ (t >>> 8)) | 0; return w; };
  const pieceLo = new Int32Array(16 * 64), pieceHi = new Int32Array(16 * 64);
  for (let i = 0; i < 16 * 64; i++) { pieceLo[i] = next(); pieceHi[i] = next(); }
  const castleLo = new Int32Array(16), castleHi = new Int32Array(16);
  // castling keys are XOR-combinations of four independent bits
  const cbLo = [next(), next(), next(), next()], cbHi = [next(), next(), next(), next()];
  for (let c = 0; c < 16; c++) for (let b = 0; b < 4; b++) if (c & (1 << b)) { castleLo[c] ^= cbLo[b]; castleHi[c] ^= cbHi[b]; }
  const epLo = new Int32Array(8), epHi = new Int32Array(8);
  for (let i = 0; i < 8; i++) { epLo[i] = next(); epHi[i] = next(); }
  return { pieceLo, pieceHi, castleLo, castleHi, epLo, epHi, sideLo: next(), sideHi: next() };
})();

// castling rights lost when a piece leaves or lands on these squares
const CASTLE_MASK = new Uint8Array(64).fill(15);
CASTLE_MASK[0] = 15 & ~CASTLE_WQ; CASTLE_MASK[7] = 15 & ~CASTLE_WK; CASTLE_MASK[4] = 15 & ~(CASTLE_WK | CASTLE_WQ);
CASTLE_MASK[56] = 15 & ~CASTLE_BQ; CASTLE_MASK[63] = 15 & ~CASTLE_BK; CASTLE_MASK[60] = 15 & ~(CASTLE_BK | CASTLE_BQ);

// ------------------------------------------------------------------ board

export class Board {
  constructor() {
    this.sq = new Uint8Array(64);
    this.stm = WHITE;
    this.castling = 0;
    this.ep = -1;            // en-passant target square, or -1
    this.halfmove = 0;
    this.fullmove = 1;
    this.kings = [4, 60];
    this.hlo = 0; this.hhi = 0;
    this._undo = [];
  }

  static start() { return Board.fromFen(START_FEN); }

  static fromFen(fen) {
    const b = new Board();
    const parts = String(fen).trim().split(/\s+/);
    if (parts.length < 2) throw new Error('That FEN is missing the side to move (w or b).');
    const rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('A FEN needs 8 rows separated by "/".');
    if (!/^[wb]$/.test(parts[1])) throw new Error('The side to move must be "w" or "b".');
    const kings = [-1, -1], kingCount = [0, 0], pawns = [0, 0], total = [0, 0];
    for (let i = 0; i < 8; i++) {
      let f = 0;
      const r = 7 - i;
      for (const ch of rows[i]) {
        if (ch >= '1' && ch <= '8') { f += +ch; continue; }
        const lower = ch.toLowerCase();
        const k = ' pnbrqk'.indexOf(lower);
        if (k <= 0) throw new Error(`"${ch}" is not a piece letter (use PNBRQK and pnbrqk).`);
        if (f > 7) throw new Error(`Row ${8 - i} of the FEN has more than 8 squares.`);
        const c = ch === lower ? BLACK : WHITE;
        if (k === PAWN && (r === 0 || r === 7)) throw new Error('A pawn cannot stand on the first or last rank.');
        b.sq[r * 8 + f] = makePiece(c, k);
        if (k === KING) { kings[c] = r * 8 + f; kingCount[c]++; }
        if (k === PAWN) pawns[c]++;
        total[c]++;
        f++;
      }
      if (f !== 8) throw new Error(`Row ${8 - i} of the FEN does not add up to 8 squares.`);
    }
    if (kingCount[0] !== 1 || kingCount[1] !== 1) throw new Error('A position needs exactly one white king and one black king.');
    if (pawns[0] > 8 || pawns[1] > 8 || total[0] > 16 || total[1] > 16) throw new Error('One side has more pieces than a chess set holds.');
    b.kings = kings;
    b.stm = parts[1] === 'b' ? BLACK : WHITE;
    if (b.kingAttacked(b.stm ^ 1)) throw new Error(`${COLOR_NAME[b.stm ^ 1]} is in check, so it cannot be ${COLOR_NAME[b.stm]}'s move.`);
    const cs = parts[2] || '-';
    b.castling = (cs.includes('K') ? CASTLE_WK : 0) | (cs.includes('Q') ? CASTLE_WQ : 0) | (cs.includes('k') ? CASTLE_BK : 0) | (cs.includes('q') ? CASTLE_BQ : 0);
    // drop rights that the piece placement contradicts
    if (b.sq[4] !== makePiece(WHITE, KING)) b.castling &= ~(CASTLE_WK | CASTLE_WQ);
    if (b.sq[7] !== makePiece(WHITE, ROOK)) b.castling &= ~CASTLE_WK;
    if (b.sq[0] !== makePiece(WHITE, ROOK)) b.castling &= ~CASTLE_WQ;
    if (b.sq[60] !== makePiece(BLACK, KING)) b.castling &= ~(CASTLE_BK | CASTLE_BQ);
    if (b.sq[63] !== makePiece(BLACK, ROOK)) b.castling &= ~CASTLE_BK;
    if (b.sq[56] !== makePiece(BLACK, ROOK)) b.castling &= ~CASTLE_BQ;
    b.ep = parts[3] && parts[3] !== '-' ? parseSq(parts[3]) : -1;
    if (b.ep >= 0) {
      // keep an en-passant square only if a pawn really just made a double step past it
      const want = b.stm === WHITE ? 5 : 2, pawnSq = b.stm === WHITE ? b.ep - 8 : b.ep + 8, fromSq = b.stm === WHITE ? b.ep + 8 : b.ep - 8;
      if (rankOf(b.ep) !== want || b.sq[pawnSq] !== makePiece(b.stm ^ 1, PAWN) || b.sq[b.ep] || b.sq[fromSq]) b.ep = -1;
    }
    b.halfmove = parseInt(parts[4] || '0', 10) || 0;
    b.fullmove = Math.max(1, parseInt(parts[5] || '1', 10) || 1);
    b.computeHash();
    return b;
  }

  clone() {
    const b = new Board();
    b.sq.set(this.sq);
    b.stm = this.stm; b.castling = this.castling; b.ep = this.ep;
    b.halfmove = this.halfmove; b.fullmove = this.fullmove;
    b.kings = [this.kings[0], this.kings[1]];
    b.hlo = this.hlo; b.hhi = this.hhi;
    return b;
  }

  fen() {
    let out = '';
    for (let r = 7; r >= 0; r--) {
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.sq[r * 8 + f];
        if (!p) { empty++; continue; }
        if (empty) { out += empty; empty = 0; }
        const l = ' pnbrqk'[kindOf(p)];
        out += colorOf(p) === WHITE ? l.toUpperCase() : l;
      }
      if (empty) out += empty;
      if (r) out += '/';
    }
    let cs = '';
    if (this.castling & CASTLE_WK) cs += 'K';
    if (this.castling & CASTLE_WQ) cs += 'Q';
    if (this.castling & CASTLE_BK) cs += 'k';
    if (this.castling & CASTLE_BQ) cs += 'q';
    const ep = this.epHashFile() >= 0 ? sqName(this.ep) : '-';
    return `${out} ${this.stm ? 'b' : 'w'} ${cs || '-'} ${ep} ${this.halfmove} ${this.fullmove}`;
  }

  /** FEN without the move counters: identifies a position. */
  epd() { return this.fen().split(' ').slice(0, 4).join(' '); }

  piece(s) { return this.sq[s]; }

  /** 53-bit position key (safe as a JS number and as a Map key). */
  key() { return (this.hhi & 0x1fffff) * 4294967296 + (this.hlo >>> 0); }
  /** 16-hex-digit position id. */
  hashHex() { return (this.hhi >>> 0).toString(16).padStart(8, '0') + (this.hlo >>> 0).toString(16).padStart(8, '0'); }

  /** The en-passant file that counts for hashing and FEN: only when a legal capture exists. */
  epHashFile() {
    const t = this.ep;
    if (t < 0) return -1;
    const f = t & 7, us = this.stm, pawn = makePiece(us, PAWN);
    const back = us === WHITE ? -8 : 8;
    if (f > 0 && this.sq[t + back - 1] === pawn && this._epSafe(t + back - 1, t)) return f;
    if (f < 7 && this.sq[t + back + 1] === pawn && this._epSafe(t + back + 1, t)) return f;
    return -1;
  }

  /** Would the en-passant capture from -> t leave our king safe? (no make(): no hashing) */
  _epSafe(from, t) {
    const sq = this.sq, us = this.stm;
    const capSq = us === WHITE ? t - 8 : t + 8;
    const mover = sq[from], victim = sq[capSq];
    sq[from] = 0; sq[capSq] = 0; sq[t] = mover;
    const ok = !this.attacked(this.kings[us], us ^ 1);
    sq[t] = 0; sq[from] = mover; sq[capSq] = victim;
    return ok;
  }

  computeHash() {
    let lo = 0, hi = 0;
    for (let s = 0; s < 64; s++) {
      const p = this.sq[s];
      if (p) { lo ^= Z.pieceLo[p * 64 + s]; hi ^= Z.pieceHi[p * 64 + s]; }
    }
    if (this.stm === BLACK) { lo ^= Z.sideLo; hi ^= Z.sideHi; }
    lo ^= Z.castleLo[this.castling]; hi ^= Z.castleHi[this.castling];
    const ef = this.epHashFile();
    if (ef >= 0) { lo ^= Z.epLo[ef]; hi ^= Z.epHi[ef]; }
    this.hlo = lo; this.hhi = hi;
  }

  // -------------------------------------------------------------- material

  material(c) {
    let m = 0;
    for (let s = 0; s < 64; s++) { const p = this.sq[s]; if (p && colorOf(p) === c) m += VALUE[kindOf(p)]; }
    return m;
  }
  /** c's material minus the opponent's. */
  materialBalance(c) { return this.material(c) - this.material(c ^ 1); }
  count(c, k) { let n = 0; const p = makePiece(c, k); for (let s = 0; s < 64; s++) if (this.sq[s] === p) n++; return n; }
  /** Squares holding piece (c, k). */
  piecesOf(c, k) { const out = [], p = makePiece(c, k); for (let s = 0; s < 64; s++) if (this.sq[s] === p) out.push(s); return out; }

  // -------------------------------------------------------------- attacks

  /** Is square s attacked by color `by`? `gone` (optional Uint8Array) marks squares treated as empty. */
  attacked(s, by, gone) {
    const sq = this.sq;
    const f = s & 7;
    const pawn = makePiece(by, PAWN);
    if (by === WHITE) {
      if (f > 0 && s >= 9 && sq[s - 9] === pawn && !(gone && gone[s - 9])) return true;
      if (f < 7 && s >= 7 && sq[s - 7] === pawn && !(gone && gone[s - 7])) return true;
    } else {
      if (f < 7 && s + 9 < 64 && sq[s + 9] === pawn && !(gone && gone[s + 9])) return true;
      if (f > 0 && s + 7 < 64 && sq[s + 7] === pawn && !(gone && gone[s + 7])) return true;
    }
    const kn = makePiece(by, KNIGHT), kg = makePiece(by, KING);
    for (const t of KNIGHT_ATT[s]) if (sq[t] === kn && !(gone && gone[t])) return true;
    for (const t of KING_ATT[s]) if (sq[t] === kg && !(gone && gone[t])) return true;
    const rq = makePiece(by, ROOK), qq = makePiece(by, QUEEN), bq = makePiece(by, BISHOP);
    for (let d = 0; d < 8; d++) {
      const ray = RAYS[d][s];
      for (let i = 0; i < ray.length; i++) {
        const t = ray[i], p = sq[t];
        if (!p || (gone && gone[t])) continue;
        if (p === qq || (d < 4 ? p === rq : p === bq)) return true;
        break;
      }
    }
    return false;
  }

  /** All squares holding `by` pieces that attack s (x-rays through `gone` squares). */
  attackers(s, by, gone) {
    const out = [];
    const sq = this.sq;
    const f = s & 7;
    const pawn = makePiece(by, PAWN);
    if (by === WHITE) {
      if (f > 0 && s >= 9 && sq[s - 9] === pawn && !(gone && gone[s - 9])) out.push(s - 9);
      if (f < 7 && s >= 7 && sq[s - 7] === pawn && !(gone && gone[s - 7])) out.push(s - 7);
    } else {
      if (f < 7 && s + 9 < 64 && sq[s + 9] === pawn && !(gone && gone[s + 9])) out.push(s + 9);
      if (f > 0 && s + 7 < 64 && sq[s + 7] === pawn && !(gone && gone[s + 7])) out.push(s + 7);
    }
    const kn = makePiece(by, KNIGHT), kg = makePiece(by, KING);
    for (const t of KNIGHT_ATT[s]) if (sq[t] === kn && !(gone && gone[t])) out.push(t);
    const rq = makePiece(by, ROOK), qq = makePiece(by, QUEEN), bq = makePiece(by, BISHOP);
    for (let d = 0; d < 8; d++) {
      const ray = RAYS[d][s];
      for (let i = 0; i < ray.length; i++) {
        const t = ray[i], p = sq[t];
        if (!p || (gone && gone[t])) continue;
        if (p === qq || (d < 4 ? p === rq : p === bq)) out.push(t);
        break;
      }
    }
    for (const t of KING_ATT[s]) if (sq[t] === kg && !(gone && gone[t])) out.push(t);
    return out;
  }

  /** Squares attacked by the piece standing on s. */
  attacksFrom(s) {
    const p = this.sq[s];
    if (!p) return [];
    const k = kindOf(p), c = colorOf(p);
    const out = [];
    if (k === PAWN) {
      const f = s & 7, fwd = c === WHITE ? 8 : -8;
      const t = s + fwd;
      if (t >= 0 && t < 64) { if (f > 0) out.push(t - 1); if (f < 7) out.push(t + 1); }
      return out;
    }
    if (k === KNIGHT) return KNIGHT_ATT[s].slice();
    if (k === KING) return KING_ATT[s].slice();
    const d0 = k === BISHOP ? 4 : 0, d1 = k === ROOK ? 4 : 8;
    for (let d = d0; d < d1; d++) {
      for (const t of RAYS[d][s]) { out.push(t); if (this.sq[t]) break; }
    }
    return out;
  }

  inCheck() { return this.attacked(this.kings[this.stm], this.stm ^ 1); }
  kingAttacked(c) { return this.attacked(this.kings[c], c ^ 1); }

  // -------------------------------------------------------------- move generation

  /** Pseudo-legal moves (king may be left in check). */
  pseudoMoves(out = [], capturesOnly = false) {
    const sq = this.sq, us = this.stm, them = us ^ 1;
    for (let s = 0; s < 64; s++) {
      const p = sq[s];
      if (!p || colorOf(p) !== us) continue;
      const k = kindOf(p);
      if (k === PAWN) { this._pawnMoves(s, out, capturesOnly); continue; }
      if (k === KNIGHT || k === KING) {
        const list = k === KNIGHT ? KNIGHT_ATT[s] : KING_ATT[s];
        for (const t of list) {
          const q = sq[t];
          if (!q) { if (!capturesOnly) out.push(s | (t << 6)); }
          else if (colorOf(q) === them) out.push(s | (t << 6) | (F_CAPTURE << 15));
        }
        if (k === KING && !capturesOnly) this._castles(s, out);
        continue;
      }
      const d0 = k === BISHOP ? 4 : 0, d1 = k === ROOK ? 4 : 8;
      for (let d = d0; d < d1; d++) {
        const ray = RAYS[d][s];
        for (let i = 0; i < ray.length; i++) {
          const t = ray[i], q = sq[t];
          if (!q) { if (!capturesOnly) out.push(s | (t << 6)); continue; }
          if (colorOf(q) === them) out.push(s | (t << 6) | (F_CAPTURE << 15));
          break;
        }
      }
    }
    return out;
  }

  _pawnMoves(s, out, capturesOnly) {
    const sq = this.sq, us = this.stm;
    const f = s & 7, r = s >> 3;
    const fwd = us === WHITE ? 8 : -8;
    const startRank = us === WHITE ? 1 : 6, promoRank = us === WHITE ? 6 : 1;
    const t = s + fwd;
    const promo = r === promoRank;
    const push = (to, flags) => {
      if (promo) { for (const pk of [QUEEN, KNIGHT, ROOK, BISHOP]) out.push(s | (to << 6) | (pk << 12) | (flags << 15)); }
      else out.push(s | (to << 6) | (flags << 15));
    };
    if (!sq[t] && (!capturesOnly || promo)) {
      push(t, 0);
      if (r === startRank && !sq[t + fwd] && !capturesOnly) out.push(s | ((t + fwd) << 6) | (F_DOUBLE << 15));
    }
    for (const df of [-1, 1]) {
      if ((df < 0 && f === 0) || (df > 0 && f === 7)) continue;
      const c = t + df, q = sq[c];
      if (q && colorOf(q) !== us) push(c, F_CAPTURE);
      else if (c === this.ep && !q) out.push(s | (c << 6) | ((F_CAPTURE | F_EP) << 15));
    }
  }

  _castles(s, out) {
    const us = this.stm, them = us ^ 1, sq = this.sq;
    if (us === WHITE && s === 4) {
      if ((this.castling & CASTLE_WK) && !sq[5] && !sq[6] && sq[7] === makePiece(WHITE, ROOK) && !this.attacked(4, them) && !this.attacked(5, them) && !this.attacked(6, them)) out.push(4 | (6 << 6) | (F_CASTLE << 15));
      if ((this.castling & CASTLE_WQ) && !sq[3] && !sq[2] && !sq[1] && sq[0] === makePiece(WHITE, ROOK) && !this.attacked(4, them) && !this.attacked(3, them) && !this.attacked(2, them)) out.push(4 | (2 << 6) | (F_CASTLE << 15));
    } else if (us === BLACK && s === 60) {
      if ((this.castling & CASTLE_BK) && !sq[61] && !sq[62] && sq[63] === makePiece(BLACK, ROOK) && !this.attacked(60, them) && !this.attacked(61, them) && !this.attacked(62, them)) out.push(60 | (62 << 6) | (F_CASTLE << 15));
      if ((this.castling & CASTLE_BQ) && !sq[59] && !sq[58] && !sq[57] && sq[56] === makePiece(BLACK, ROOK) && !this.attacked(60, them) && !this.attacked(59, them) && !this.attacked(58, them)) out.push(60 | (58 << 6) | (F_CASTLE << 15));
    }
  }

  /** Does the (pseudo-legal) move leave our king safe? */
  isLegalPseudo(m) {
    this.make(m);
    const ok = !this.attacked(this.kings[this.stm ^ 1], this.stm);
    this.unmake();
    return ok;
  }

  legalMoves(capturesOnly = false) {
    const ps = this.pseudoMoves([], capturesOnly);
    const out = [];
    for (const m of ps) if (this.isLegalPseudo(m)) out.push(m);
    return out;
  }

  /** Captures only (including promotions). */
  legalCaptures() { return this.legalMoves(true); }

  hasLegalMove() {
    const ps = this.pseudoMoves([]);
    for (const m of ps) if (this.isLegalPseudo(m)) return true;
    return false;
  }
  isCheckmate() { return this.inCheck() && !this.hasLegalMove(); }
  isStalemate() { return !this.inCheck() && !this.hasLegalMove(); }

  insufficientMaterial() {
    let minors = 0, bishopsColor = -1, sameColorBishops = true;
    for (let s = 0; s < 64; s++) {
      const p = this.sq[s];
      if (!p) continue;
      const k = kindOf(p);
      if (k === KING) continue;
      if (k === PAWN || k === ROOK || k === QUEEN) return false;
      minors++;
      if (k === BISHOP) {
        const c = ((s & 7) + (s >> 3)) & 1;
        if (bishopsColor < 0) bishopsColor = c; else if (bishopsColor !== c) sameColorBishops = false;
      } else sameColorBishops = false;
    }
    return minors <= 1 || sameColorBishops;
  }

  /** Is m (from any source: uci parse, other generator) legal here? Returns the normalized move or 0. */
  findLegal(m) {
    for (const x of this.legalMoves()) if (sameMove(x, m)) return x;
    return 0;
  }

  // -------------------------------------------------------------- make / unmake

  make(m) {
    const sq = this.sq;
    const from = m & 63, to = (m >> 6) & 63, promo = (m >> 12) & 7, flags = (m >> 15) & 15;
    const us = this.stm, them = us ^ 1;
    const p = sq[from];
    let captured = sq[to], capSq = to;
    if (flags & F_EP) { capSq = us === WHITE ? to - 8 : to + 8; captured = sq[capSq]; }
    this._undo.push({ m, captured, castling: this.castling, ep: this.ep, halfmove: this.halfmove, hlo: this.hlo, hhi: this.hhi });
    let lo = this.hlo, hi = this.hhi;
    const ef = this.epHashFile();
    if (ef >= 0) { lo ^= Z.epLo[ef]; hi ^= Z.epHi[ef]; }
    lo ^= Z.castleLo[this.castling]; hi ^= Z.castleHi[this.castling];
    if (captured) { sq[capSq] = 0; lo ^= Z.pieceLo[captured * 64 + capSq]; hi ^= Z.pieceHi[captured * 64 + capSq]; }
    sq[from] = 0; lo ^= Z.pieceLo[p * 64 + from]; hi ^= Z.pieceHi[p * 64 + from];
    const placed = promo ? makePiece(us, promo) : p;
    sq[to] = placed; lo ^= Z.pieceLo[placed * 64 + to]; hi ^= Z.pieceHi[placed * 64 + to];
    if (flags & F_CASTLE) {
      let rf, rt;
      if (to === 6) { rf = 7; rt = 5; } else if (to === 2) { rf = 0; rt = 3; } else if (to === 62) { rf = 63; rt = 61; } else { rf = 56; rt = 59; }
      const rook = sq[rf];
      sq[rf] = 0; sq[rt] = rook;
      lo ^= Z.pieceLo[rook * 64 + rf] ^ Z.pieceLo[rook * 64 + rt];
      hi ^= Z.pieceHi[rook * 64 + rf] ^ Z.pieceHi[rook * 64 + rt];
    }
    if (kindOf(p) === KING) this.kings[us] = to;
    this.castling &= CASTLE_MASK[from] & CASTLE_MASK[to];
    this.ep = flags & F_DOUBLE ? (from + to) >> 1 : -1;
    this.halfmove = kindOf(p) === PAWN || captured ? 0 : this.halfmove + 1;
    if (us === BLACK) this.fullmove++;
    this.stm = them;
    lo ^= Z.sideLo; hi ^= Z.sideHi;
    lo ^= Z.castleLo[this.castling]; hi ^= Z.castleHi[this.castling];
    this.hlo = lo; this.hhi = hi;
    const nef = this.epHashFile();
    if (nef >= 0) { this.hlo ^= Z.epLo[nef]; this.hhi ^= Z.epHi[nef]; }
  }

  unmake() {
    const u = this._undo.pop();
    const m = u.m, sq = this.sq;
    const from = m & 63, to = (m >> 6) & 63, promo = (m >> 12) & 7, flags = (m >> 15) & 15;
    this.stm ^= 1;
    const us = this.stm;
    if (us === BLACK) this.fullmove--;
    const placed = sq[to];
    sq[from] = promo ? makePiece(us, PAWN) : placed;
    sq[to] = 0;
    if (flags & F_EP) sq[us === WHITE ? to - 8 : to + 8] = u.captured;
    else sq[to] = u.captured;
    if (flags & F_CASTLE) {
      let rf, rt;
      if (to === 6) { rf = 7; rt = 5; } else if (to === 2) { rf = 0; rt = 3; } else if (to === 62) { rf = 63; rt = 61; } else { rf = 56; rt = 59; }
      sq[rf] = sq[rt]; sq[rt] = 0;
    }
    if (kindOf(sq[from]) === KING) this.kings[us] = from;
    this.castling = u.castling; this.ep = u.ep; this.halfmove = u.halfmove;
    this.hlo = u.hlo; this.hhi = u.hhi;
  }

  /** A copy with the move made. */
  made(m) { const b = this.clone(); b.make(m); b._undo = []; return b; }

  /** Pass the turn (for threat detection). Not reversible with unmake. */
  makeNull() {
    const ef = this.epHashFile();
    if (ef >= 0) { this.hlo ^= Z.epLo[ef]; this.hhi ^= Z.epHi[ef]; }
    this.ep = -1;
    this.stm ^= 1;
    this.hlo ^= Z.sideLo; this.hhi ^= Z.sideHi;
  }
  nulled() { const b = this.clone(); b.makeNull(); return b; }

  // -------------------------------------------------------------- notation

  san(m) {
    const from = mvFrom(m), to = mvTo(m), p = this.sq[from];
    if (!p) return '??';
    let s;
    if (isCastle(m)) s = (to & 7) === 6 ? 'O-O' : 'O-O-O';
    else {
      const k = kindOf(p);
      if (k === PAWN) {
        s = isCapture(m) ? FILES[from & 7] + 'x' + sqName(to) : sqName(to);
        const pr = mvPromo(m);
        if (pr) s += '=' + KIND_LETTER[pr];
      } else {
        s = KIND_LETTER[k];
        // disambiguation
        const others = this.legalMoves().filter((x) => mvTo(x) === to && mvFrom(x) !== from && this.sq[mvFrom(x)] === p);
        if (others.length) {
          const sameFile = others.some((x) => (mvFrom(x) & 7) === (from & 7));
          const sameRank = others.some((x) => (mvFrom(x) >> 3) === (from >> 3));
          if (!sameFile) s += FILES[from & 7];
          else if (!sameRank) s += (from >> 3) + 1;
          else s += sqName(from);
        }
        if (isCapture(m)) s += 'x';
        s += sqName(to);
      }
    }
    const b = this.made(m);
    if (b.inCheck()) s += b.hasLegalMove() ? '+' : '#';
    return s;
  }

  /** Parse SAN (tolerant: ignores +#!? and accepts 0-0, e8Q, e8=Q). Returns a legal move or 0. */
  parseSan(raw) {
    let t = String(raw).trim().replace(/[+#!?]+$/g, '').replace(/[+#]/g, '');
    if (!t) return 0;
    const legal = this.legalMoves();
    if (/^(O-O-O|0-0-0)$/i.test(t)) return legal.find((m) => isCastle(m) && (mvTo(m) & 7) === 2) || 0;
    if (/^(O-O|0-0)$/i.test(t)) return legal.find((m) => isCastle(m) && (mvTo(m) & 7) === 6) || 0;
    let promo = 0;
    const pm = t.match(/=?([QRBNqrbn])$/);
    if (pm && /[a-h][18]=?[QRBNqrbn]$/.test(t)) { promo = ' pnbrqk'.indexOf(pm[1].toLowerCase()); t = t.slice(0, t.length - pm[0].length); }
    let kind = PAWN;
    if (/^[NBRQK]/.test(t)) { kind = ' PNBRQK'.indexOf(t[0]); t = t.slice(1); }
    t = t.replace('x', '').replace('-', '');
    const dest = parseSq(t.slice(-2));
    if (dest < 0) return 0;
    const dis = t.slice(0, -2);
    let df = -1, dr = -1;
    for (const ch of dis) {
      if (ch >= 'a' && ch <= 'h') df = ch.charCodeAt(0) - 97;
      else if (ch >= '1' && ch <= '8') dr = ch.charCodeAt(0) - 49;
    }
    const cands = legal.filter((m) => {
      if (mvTo(m) !== dest) return false;
      const p = this.sq[mvFrom(m)];
      if (kindOf(p) !== kind) return false;
      if (df >= 0 && (mvFrom(m) & 7) !== df) return false;
      if (dr >= 0 && (mvFrom(m) >> 3) !== dr) return false;
      if (kind === PAWN && mvPromo(m) !== (promo || (mvPromo(m) ? QUEEN : 0))) return false;
      return true;
    });
    return cands.length === 1 ? cands[0] : 0;
  }

  /** Parse "e2e4" / "e7e8q"; also king-takes-rook castling ("e1h1"). Returns a legal move or 0. */
  parseUci(s) {
    if (!s || s.length < 4) return 0;
    const from = parseSq(s.slice(0, 2));
    let to = parseSq(s.slice(2, 4));
    if (from < 0 || to < 0) return 0;
    const promo = s.length > 4 ? ' pnbrqk'.indexOf(s[4].toLowerCase()) : 0;
    const p = this.sq[from];
    if (p && kindOf(p) === KING && this.sq[to] === makePiece(colorOf(p), ROOK)) {
      to = to > from ? from + 2 : from - 2; // king takes own rook = castling
    }
    for (const m of this.legalMoves()) {
      if (mvFrom(m) === from && mvTo(m) === to && (mvPromo(m) || 0) === (promo > 0 ? promo : mvPromo(m) ? QUEEN : 0)) return m;
    }
    return 0;
  }

  parseMove(s) { return this.parseUci(s) || this.parseSan(s); }

  /**
   * Fast SAN parser for bulk PGN processing: finds the origin square directly
   * instead of generating every legal move. Returns a legal move or 0.
   */
  parseSanFast(raw) {
    let t = raw;
    let end = t.length;
    while (end > 0) { const c = t.charCodeAt(end - 1); if (c === 43 || c === 35 || c === 33 || c === 63) end--; else break; } // + # ! ?
    if (end !== t.length) t = t.slice(0, end);
    const us = this.stm, sq = this.sq;
    const c0 = t.charCodeAt(0);
    if (c0 === 79 || c0 === 48) { // O or 0
      const long = t.length >= 5;
      const from = us === WHITE ? 4 : 60;
      const to = long ? from - 2 : from + 2;
      const m = from | (to << 6) | (F_CASTLE << 15);
      const ps = [];
      this._castles(from, ps);
      return ps.includes(m) ? m : 0;
    }
    let promo = 0;
    const eq = t.indexOf('=');
    if (eq > 0) { promo = ' pnbrqk'.indexOf(t[eq + 1].toLowerCase()); t = t.slice(0, eq); }
    else {
      const last = t[t.length - 1];
      if (last >= 'A' && last <= 'Z' && t.length >= 3) { promo = ' pnbrqk'.indexOf(last.toLowerCase()); t = t.slice(0, -1); }
    }
    const dest = (t.charCodeAt(t.length - 2) - 97) + (t.charCodeAt(t.length - 1) - 49) * 8;
    if (dest < 0 || dest > 63) return 0;
    if (c0 >= 97 && c0 <= 104) { // pawn
      const fwd = us === WHITE ? 8 : -8;
      if (t.length >= 4 && t[1] === 'x') {
        const ff = c0 - 97;
        const from = ((dest - fwd) & ~7) | ff;
        if (from < 0 || from > 63 || sq[from] !== makePiece(us, PAWN)) return 0;
        let flags = F_CAPTURE;
        if (dest === this.ep && !sq[dest]) flags |= F_EP;
        const m = from | (dest << 6) | ((promo || 0) << 12) | (flags << 15);
        return this.isLegalPseudo(m) ? m : 0;
      }
      let from = dest - fwd, flags = 0;
      if (sq[from] !== makePiece(us, PAWN)) {
        if (!sq[from] && sq[from - fwd] === makePiece(us, PAWN)) { from -= fwd; flags = F_DOUBLE; } else return 0;
      }
      if (sq[dest]) return 0;
      const m = from | (dest << 6) | ((promo || 0) << 12) | (flags << 15);
      return this.isLegalPseudo(m) ? m : 0;
    }
    const kind = ' PNBRQK'.indexOf(t[0]);
    if (kind < 2) return 0;
    const piece = makePiece(us, kind);
    let df = -1, dr = -1;
    for (let i = 1; i < t.length - 2; i++) {
      const ch = t.charCodeAt(i);
      if (ch >= 97 && ch <= 104) df = ch - 97; else if (ch >= 49 && ch <= 56) dr = ch - 49;
    }
    const cands = [];
    if (kind === KNIGHT || kind === KING) {
      for (const s of (kind === KNIGHT ? KNIGHT_ATT : KING_ATT)[dest]) if (sq[s] === piece) cands.push(s);
    } else {
      const d0 = kind === BISHOP ? 4 : 0, d1 = kind === ROOK ? 4 : 8;
      for (let d = d0; d < d1; d++) {
        const ray = RAYS[d][dest];
        for (let i = 0; i < ray.length; i++) { const p = sq[ray[i]]; if (!p) continue; if (p === piece) cands.push(ray[i]); break; }
      }
    }
    const target = sq[dest];
    if (target && colorOf(target) === us) return 0;
    const flags = target ? F_CAPTURE : 0;
    let found = 0, n = 0;
    for (const s of cands) {
      if (df >= 0 && (s & 7) !== df) continue;
      if (dr >= 0 && (s >> 3) !== dr) continue;
      const m = s | (dest << 6) | (flags << 15);
      if (cands.length > 1 && !this.isLegalPseudo(m)) continue;
      found = m; n++;
    }
    if (n !== 1) return 0;
    return cands.length > 1 || this.isLegalPseudo(found) ? found : 0;
  }

  // -------------------------------------------------------------- exchanges

  /** Static exchange evaluation of move m (gain for the side to move). */
  see(m) {
    const t = mvTo(m);
    const gone = new Uint8Array(64);
    const gain = new Int32Array(34);
    let d = 0;
    gain[0] = isEp(m) ? 100 : (this.sq[t] ? SEE_VALUE[kindOf(this.sq[t])] : 0);
    const mover = this.sq[mvFrom(m)];
    if (!mover) return 0;
    let aKind = kindOf(mover);
    const pr = mvPromo(m);
    if (pr) { gain[0] += SEE_VALUE[pr] - 100; aKind = pr; }
    if (isEp(m)) gone[this.stm === WHITE ? t - 8 : t + 8] = 1;
    let fromSq = mvFrom(m);
    let side = this.stm;
    for (;;) {
      d++;
      gain[d] = SEE_VALUE[aKind] - gain[d - 1];
      gone[fromSq] = 1;
      side ^= 1;
      const atk = this.attackers(t, side, gone);
      if (!atk.length) break;
      let pick = -1, pk = 99;
      for (const s of atk) { const k = kindOf(this.sq[s]); if (k < pk) { pk = k; pick = s; } }
      if (pk === KING) {
        gone[pick] = 1;
        const back = this.attackers(t, side ^ 1, gone);
        gone[pick] = 0;
        if (back.length) break;
      }
      fromSq = pick; aKind = pk;
      if (d >= 32) break;
    }
    while (d > 1) { d--; gain[d - 1] = -Math.max(-gain[d - 1], gain[d]); }
    return gain[0];
  }

  /** Value the opponent wins by capturing the piece on s (0 if it is safe). */
  hangingValue(s) {
    const p = this.sq[s];
    if (!p) return 0;
    const them = colorOf(p) ^ 1;
    const atk = this.attackers(s, them);
    if (!atk.length) return 0;
    const b = this.stm === them ? this : this.nulled();
    let best = 0;
    for (const from of atk) {
      let flags = F_CAPTURE;
      let promo = 0;
      if (kindOf(b.sq[from]) === PAWN && ((s >> 3) === 0 || (s >> 3) === 7)) promo = QUEEN;
      const m = encode(from, s, promo, flags);
      if (!b.isLegalPseudo(m)) continue;
      best = Math.max(best, b.see(m));
    }
    return best;
  }

  perft(depth) {
    if (depth === 0) return 1;
    let n = 0;
    for (const m of this.pseudoMoves([])) {
      this.make(m);
      if (!this.attacked(this.kings[this.stm ^ 1], this.stm)) n += depth === 1 ? 1 : this.perft(depth - 1);
      this.unmake();
    }
    return n;
  }
}

// ------------------------------------------------------------------ line helpers

export function boardAfter(start, moves) {
  const b = start.clone();
  for (const m of moves) b.make(m);
  b._undo = [];
  return b;
}

/** Play SAN/UCI tokens from `start`; returns moves or throws on the first bad token. */
export function playLine(start, tokens) {
  const b = start.clone();
  const out = [];
  for (const t of tokens) {
    const m = b.parseMove(t);
    if (!m) throw new Error(`Illegal move "${t}" in ${b.fen()}`);
    out.push(m); b.make(m);
  }
  return out;
}

export function sans(start, moves) {
  const b = start.clone();
  const out = [];
  for (const m of moves) { out.push(b.san(m)); b.make(m); }
  return out;
}

/** "1.e4 e5 2.Nf3" style text. firstPly = ply index of the first move (0 = White's first). */
export function movetext(sanList, firstPly = 0) {
  let out = '';
  sanList.forEach((s, i) => {
    const ply = firstPly + i;
    if (ply % 2 === 0) out += (out ? ' ' : '') + `${ply / 2 + 1}.${s}`;
    else out += i === 0 ? `${(ply - 1) / 2 + 1}...${s}` : ` ${s}`;
  });
  return out;
}

/** "5." or "5..." prefix for the move played at this ply. */
export function plyLabel(ply) { return ply % 2 === 0 ? `${ply / 2 + 1}.` : `${(ply - 1) / 2 + 1}...`; }

/** Split "1.e4 e5 2.Nf3 {note}" into SAN tokens (comments and numbers dropped). */
export function splitMovetext(s) {
  return String(s).replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\$\d+/g, ' ')
    .split(/\s+/).map((t) => t.replace(/^\d+\.(\.\.)?/, '')).filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
}
