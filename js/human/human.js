// "What do humans play here?" Four sources, blended:
//   1. the bundled tree: real moves from millions of rated Lichess games (CC0),
//      per rating band, with how each move scored
//   2. the live Lichess opening explorer (needs the user's own free token)
//   3. games the user imported (a chess.com or Lichess username, or PGN files)
//   4. the human move model: softmax weights trained on real Lichess moves, used
//      as a prior everywhere and on its own once a line leaves the data
import { Board, uci, mvFrom, mvTo, mvPromo, sameMove } from '../core/board.js';
import { moveFeatures, softmax, NF } from './features.js';

export const BANDS = [
  { id: 0, label: 'Under 1200', short: '<1200', min: 0, max: 1199, center: 1000, explorer: '0,1000' },
  { id: 1, label: '1200 to 1499', short: '1200s-1400s', min: 1200, max: 1499, center: 1350, explorer: '1200,1400' },
  { id: 2, label: '1500 to 1799', short: '1500s-1700s', min: 1500, max: 1799, center: 1650, explorer: '1400,1600' },
  { id: 3, label: '1800 to 2099', short: '1800s-2000s', min: 1800, max: 2099, center: 1950, explorer: '1800,2000' },
  { id: 4, label: '2100 and up', short: '2100+', min: 2100, max: 4000, center: 2300, explorer: '2200,2500' },
];
export const bandForRating = (r) => (r < 1200 ? 0 : r < 1500 ? 1 : r < 1800 ? 2 : r < 2100 ? 3 : 4);

// ------------------------------------------------------------------ bundled tree

export class HumanTree {
  constructor() { this.index = new Map(); this.buf = null; this.games = 0; this.nb = 5; }

  static async load(url) {
    const t = new HumanTree();
    const res = await fetch(url);
    if (!res.ok) throw new Error('tree ' + res.status);
    let buf = await res.arrayBuffer();
    // still gzip? (a host that sends .gz with Content-Encoding: gzip has the browser unpack it already)
    const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
    if (head[0] === 0x1f && head[1] === 0x8b) {
      if (typeof DecompressionStream === 'undefined') throw new Error('this browser cannot unpack gzip');
      buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }
    t.parse(buf);
    return t;
  }

  static fromBuffer(buf) { const t = new HumanTree(); t.parse(buf); return t; }

  parse(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x5448464f) throw new Error('not an Opening Forge tree');
    this.nb = dv.getUint8(6);
    const count = dv.getUint32(8, true);
    this.games = dv.getUint32(12, true);
    this.buf = new Uint8Array(buf);
    this.dv = dv;
    let off = 16;
    const nb = this.nb;
    const u8 = this.buf;
    for (let i = 0; i < count; i++) {
      const lo = dv.getUint32(off, true), hi = dv.getUint32(off + 4, true);
      this.index.set(hi * 4294967296 + lo, off);
      const nMoves = u8[off + 8];
      off += 9;
      for (let q = 0; q < nb; q++) { while (u8[off++] & 128); }
      for (let j = 0; j < nMoves; j++) {
        off += 2;
        for (let q = 0; q < nb; q++) { while (u8[off++] & 128); }
        off += nb;
      }
    }
  }

  has(key) { return this.index.has(key); }

  /** Decoded entry: {n:[bands], moves:[{m, c:[bands], s:[bands|null]}]} or null. */
  get(key) {
    const off0 = this.index.get(key);
    if (off0 === undefined) return null;
    const u8 = this.buf, nb = this.nb;
    let off = off0 + 8;
    const nMoves = u8[off++];
    const readVar = () => { let v = 0, mul = 1, b; do { b = u8[off++]; v += (b & 127) * mul; mul *= 128; } while (b & 128); return v; };
    const n = []; for (let q = 0; q < nb; q++) n.push(readVar());
    const moves = [];
    for (let j = 0; j < nMoves; j++) {
      const m = u8[off] | (u8[off + 1] << 8); off += 2;
      const c = []; for (let q = 0; q < nb; q++) c.push(readVar());
      const s = []; for (let q = 0; q < nb; q++) { const v = u8[off++]; s.push(v === 255 ? null : v / 254); }
      moves.push({ m, c, s });
    }
    return { n, moves };
  }
}

// ------------------------------------------------------------------ model

export class HumanModel {
  constructor(json) {
    this.bands = json.bands.map((b) => Float32Array.from(b.w));
    this.meta = json;
  }
  /** Weights for a band index (fractional values blend neighbouring bands). */
  weights(band) {
    const lo = Math.max(0, Math.min(this.bands.length - 1, Math.floor(band)));
    const hi = Math.min(this.bands.length - 1, lo + 1);
    const t = Math.max(0, Math.min(1, band - lo));
    if (t === 0 || lo === hi) return this.bands[lo];
    const w = new Float32Array(NF);
    for (let i = 0; i < NF; i++) w[i] = this.bands[lo][i] * (1 - t) + this.bands[hi][i] * t;
    return w;
  }
  /** [{move, p}] for every legal move, most likely first. */
  predict(board, band, prev = '') {
    const { moves, rows } = moveFeatures(board, prev);
    if (!moves.length) return [];
    const p = softmax(rows, this.weights(band));
    return moves.map((m, i) => ({ move: m, p: p[i] })).sort((a, b) => b.p - a.p);
  }
}

// ------------------------------------------------------------------ personal trees (imported games)

export class GameTree {
  constructor(name) { this.name = name; this.map = new Map(); this.games = 0; }
  addGame(moves, playerColor, result) {
    // moves: array of [key, move] pairs; record every move (by both sides) keyed by position
    this.games++;
    for (const [key, m, mover] of moves) {
      let e = this.map.get(key);
      if (!e) { e = { n: 0, moves: new Map(), byPlayer: 0 }; this.map.set(key, e); }
      e.n++;
      if (mover === playerColor) e.byPlayer++;
      const k = m & 0x7fff;
      const x = e.moves.get(k) || { n: 0, score: 0, byPlayer: 0 };
      x.n++;
      if (mover === playerColor) x.byPlayer++;
      const s = result === 0.5 ? 0.5 : (result === (mover === 0 ? 1 : 0) ? 1 : 0);
      x.score += s;
      e.moves.set(k, x);
    }
  }
  get(key) { return this.map.get(key) || null; }
  toJSON() { return { name: this.name, games: this.games, map: [...this.map].map(([k, e]) => [k, e.n, e.byPlayer, [...e.moves]]) }; }
  static fromJSON(j) {
    const t = new GameTree(j.name); t.games = j.games;
    for (const [k, n, byPlayer, moves] of j.map) t.map.set(k, { n, byPlayer, moves: new Map(moves) });
    return t;
  }
}

// ------------------------------------------------------------------ facade

export class Human {
  constructor() {
    this.tree = null;
    this.model = null;
    this.meta = null;
    this.explorerToken = '';
    this.explorerSpeeds = 'blitz,rapid,classical';
    this.useExplorer = false;
    this.personal = null;       // GameTree of an imported player
    this.cache = new Map();
    this.explorerCache = new Map();
    this.prior = 10;            // pseudo-games the model prior is worth
  }

  async init(base = './data/human/') {
    const [meta, model] = await Promise.all([
      fetch(base + 'meta.json').then((r) => r.json()).catch(() => null),
      fetch(base + 'model.json').then((r) => r.json()).catch(() => null),
    ]);
    this.meta = meta;
    if (model) this.model = new HumanModel(model);
    try { this.tree = await HumanTree.load(base + 'tree.bin.gz'); } catch (e) {
      try { this.tree = await HumanTree.load(base + 'tree.bin'); } catch (e2) { console.warn('human tree unavailable', e2); }
    }
  }

  /** Raw counts for one band from the bundled tree, smoothed with neighbouring bands. */
  treeCounts(board, band) {
    if (!this.tree) return null;
    const e = this.tree.get(board.key());
    if (!e) return null;
    const b = Math.round(band);
    const w = (q) => (q === b ? 1 : Math.abs(q - b) === 1 ? 0.3 : 0);
    let total = 0;
    for (let q = 0; q < e.n.length; q++) total += e.n[q] * w(q);
    const moves = [];
    const legalList = board.legalMoves();
    for (const x of e.moves) {
      const legal = legalList.find((y) => (y & 0x7fff) === x.m);
      if (!legal) continue;
      let n = 0, sc = 0, sn = 0;
      for (let q = 0; q < x.c.length; q++) {
        n += x.c[q] * w(q);
        if (x.s[q] !== null) { sc += x.s[q] * x.c[q] * w(q); sn += x.c[q] * w(q); }
      }
      moves.push({ move: legal, n, score: sn > 0 ? sc / sn : null });
    }
    // every band, for the "all players" view
    const all = e.n.reduce((a, c) => a + c, 0);
    return { total, all, moves, raw: e };
  }

  /**
   * Probability of each human reply. opts: {band (0-4, fractional ok), prev (uci), source: 'auto'|'tree'|'model'|'personal'}
   * Returns {moves:[{move, uci, p, n, score}], total, source}
   */
  distribution(board, opts = {}) {
    const band = opts.band ?? 2;
    const key = `${board.key()}|${band}|${opts.source || 'auto'}|${this.personal ? this.personal.games : 0}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const prior = this.model ? this.model.predict(board, band, opts.prev || '') : board.legalMoves().map((m, i, a) => ({ move: m, p: 1 / a.length }));
    const priorMap = new Map(prior.map((x) => [x.move, x.p]));
    let counts = null, source = 'model';
    if (opts.source !== 'model') {
      if (opts.source === 'personal' && this.personal) {
        // only the moves the scouted player made themselves; elsewhere, everyone's
        const e = this.personal.get(board.key());
        if (e && e.byPlayer > 0) {
          const legalList = board.legalMoves();
          counts = { total: e.byPlayer, moves: [...e.moves].filter(([, x]) => x.byPlayer > 0).map(([m, x]) => ({ move: legalList.find((y) => (y & 0x7fff) === m), n: x.byPlayer, score: x.n ? x.score / x.n : null })).filter((x) => x.move) };
          source = 'personal';
        } else {
          counts = this.treeCounts(board, band);
          if (counts) source = 'tree';
        }
      } else {
        counts = this.treeCounts(board, band);
        if (counts) source = 'tree';
      }
    }
    const alpha = this.prior;
    const N = counts ? counts.total : 0;
    const nMap = new Map(counts ? counts.moves.map((x) => [x.move, x]) : []);
    const out = prior.map(({ move, p }) => {
      const c = nMap.get(move);
      const n = c ? c.n : 0;
      return { move, uci: uci(move), p: (n + alpha * p) / (N + alpha), n: Math.round(n), score: c ? c.score : null, model: p };
    }).sort((a, b) => b.p - a.p);
    const res = { moves: out, total: Math.round(N), source: source === 'personal' ? 'personal' : N >= 30 ? source : N > 0 ? 'mixed' : 'model', all: counts?.all ?? 0 };
    if (this.cache.size > 5000) this.cache.clear();
    this.cache.set(key, res);
    return res;
  }

  /** Live Lichess explorer (players database). Needs the user's token. */
  async explorer(board, band, opts = {}) {
    if (!this.explorerToken) throw new Error('Add your free Lichess token in Settings to use the live explorer.');
    const ratings = BANDS[Math.round(band)]?.explorer || '1600';
    const fen = board.fen();
    const k = `${fen}|${ratings}|${this.explorerSpeeds}`;
    if (this.explorerCache.has(k)) return this.explorerCache.get(k);
    const url = `https://explorer.lichess.ovh/lichess?variant=standard&speeds=${encodeURIComponent(this.explorerSpeeds)}&ratings=${encodeURIComponent(ratings)}&moves=25&topGames=0&recentGames=0&fen=${encodeURIComponent(fen)}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${this.explorerToken}` }, signal: opts.signal });
    if (res.status === 401) throw new Error('Lichess rejected the token (401). Check it in Settings.');
    if (res.status === 429) throw new Error('Lichess says slow down (429). Try again in a minute.');
    if (!res.ok) throw new Error('Lichess explorer answered ' + res.status);
    const j = await res.json();
    const total = (j.white || 0) + (j.draws || 0) + (j.black || 0);
    const moves = (j.moves || []).map((m) => {
      const mv = board.parseUci(m.uci);
      const n = m.white + m.draws + m.black;
      const win = board.stm === 0 ? m.white : m.black;
      return mv ? { move: mv, uci: uci(mv), n, p: total ? n / total : 0, score: n ? (win + m.draws / 2) / n : null, san: m.san } : null;
    }).filter(Boolean);
    const out = { moves, total, source: 'explorer', opening: j.opening };
    this.explorerCache.set(k, out);
    return out;
  }
}

export const human = new Human();
