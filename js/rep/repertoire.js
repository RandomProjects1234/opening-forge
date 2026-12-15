// An opening is a tree of moves from a start position, plus everything the
// user writes about it: comments, NAG symbols, arrows, tags, a name, a
// mnemonic. Boards are derived on demand (and cached), never stored.
import { Board, START_FEN, BLACK, uci as uciOf } from '../core/board.js';

export const newId = (p = 'op') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const NAG_SYMBOL = {
  1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!', 7: '□', 10: '=', 13: '∞', 14: '⩲', 15: '⩱', 16: '±', 17: '∓', 18: '+−', 19: '−+',
  22: '⨀', 32: '⟳', 36: '↑', 40: '→', 44: '=∞', 132: '⇆', 140: '∆', 146: 'N',
};
export const NAG_NAME = {
  1: 'Good move', 2: 'Mistake', 3: 'Brilliant move', 4: 'Blunder', 5: 'Interesting move', 6: 'Dubious move', 7: 'Only move',
  10: 'Equal position', 13: 'Unclear position', 14: 'White is slightly better', 15: 'Black is slightly better', 16: 'White is better',
  17: 'Black is better', 18: 'White is winning', 19: 'Black is winning', 22: 'Zugzwang', 32: 'Development advantage', 36: 'Initiative',
  40: 'Attack', 44: 'Compensation', 132: 'Counterplay', 140: 'With the idea', 146: 'Novelty',
};
export const MOVE_NAGS = [3, 1, 5, 6, 2, 4, 7];
export const POS_NAGS = [10, 13, 14, 15, 16, 17, 18, 19];
export const IDEA_NAGS = [44, 40, 36, 32, 132, 140, 22, 146];

/** Tags a move can carry; they colour the move list and feed the trainer. */
export const NODE_TAGS = {
  trap: { label: 'Trap', color: '#d9437a', hint: 'The opponent can go wrong here' },
  gambit: { label: 'Gambit', color: '#e07b39', hint: 'Material is offered' },
  key: { label: 'Key move', color: '#4aa8ff', hint: 'Must remember' },
  sideline: { label: 'Sideline', color: '#8c93a6', hint: 'Rare, learn later' },
  dubious: { label: 'Dubious', color: '#f2b33d', hint: 'Objectively shaky' },
  skip: { label: 'Skip in training', color: '#6f7890', hint: 'The trainer leaves this out' },
};

export const OPENING_COLORS = ['#6b7cf0', '#1fc1b6', '#7fba4c', '#e0b53a', '#e07b39', '#e0453c', '#d9437a', '#c58af9', '#4aa8ff', '#8c93a6'];

export function startPlyOf(fen) {
  const p = String(fen).trim().split(/\s+/);
  const full = Math.max(1, parseInt(p[5] || '1', 10) || 1);
  return (full - 1) * 2 + (p[1] === 'b' ? 1 : 0);
}

export class Opening {
  constructor(o = {}) {
    this.id = o.id || newId();
    this.name = o.name || 'Untitled opening';
    this.side = o.side === 'black' ? 'black' : 'white';
    this.startFen = o.startFen || START_FEN;
    this.about = o.about || '';
    this.mnemonic = o.mnemonic || '';
    this.tags = Array.isArray(o.tags) ? o.tags : [];
    this.color = o.color || OPENING_COLORS[Math.floor(Math.random() * OPENING_COLORS.length)];
    this.created = o.created || Date.now();
    this.updated = o.updated || Date.now();
    this.source = o.source || '';
    this.starred = !!o.starred;
    this.seq = o.seq || 1;
    this.nodes = o.nodes || { r: { id: 'r', parent: null, children: [], ply: startPlyOf(this.startFen), comment: '' } };
    this.cursor = o.cursor || 'r';
    this._boards = new Map();
    this._moves = new Map();
    this._keys = null;
  }

  static create(opts = {}) { return new Opening(opts); }
  static fromJSON(j) { return new Opening(structuredClone(j)); }

  toJSON() {
    return {
      id: this.id, name: this.name, side: this.side, startFen: this.startFen, about: this.about, mnemonic: this.mnemonic,
      tags: this.tags, color: this.color, created: this.created, updated: this.updated, source: this.source, starred: this.starred,
      seq: this.seq, nodes: this.nodes, cursor: this.cursor,
    };
  }

  clone(newIdToo = true) {
    const o = Opening.fromJSON(this.toJSON());
    if (newIdToo) { o.id = newId(); o.created = o.updated = Date.now(); }
    return o;
  }

  get root() { return this.nodes.r; }
  node(id) { return this.nodes[id]; }
  get size() { return Object.keys(this.nodes).length - 1; }
  touch() { this.updated = Date.now(); this._keys = null; }

  _board(id) {
    let b = this._boards.get(id);
    if (!b) {
      const n = this.nodes[id];
      if (!n || !n.parent) b = Board.fromFen(this.startFen);
      else {
        b = this._board(n.parent).clone();
        const m = b.parseUci(n.uci);
        if (m) b.make(m);
        b._undo = [];
      }
      this._boards.set(id, b);
    }
    return b;
  }
  /** A fresh copy of the position after node `id`. */
  boardAt(id) { return this._board(id).clone(); }
  /** The encoded kernel move of node `id` (0 for the root). */
  moveOf(id) {
    if (this._moves.has(id)) return this._moves.get(id);
    const n = this.nodes[id];
    const m = n && n.parent ? this._board(n.parent).parseUci(n.uci) : 0;
    this._moves.set(id, m);
    return m;
  }

  /** Ids from the first move to `id` (root excluded). */
  path(id) {
    const out = [];
    for (let n = this.nodes[id]; n && n.parent; n = this.nodes[n.parent]) out.push(n.id);
    return out.reverse();
  }
  ucis(id) { return this.path(id).map((x) => this.nodes[x].uci); }
  sans(id) { return this.path(id).map((x) => this.nodes[x].san); }
  /** 'white' or 'black': who played the move that leads to node `id`. */
  mover(id) { const n = this.nodes[id]; return (n.ply - 1) % 2 === 0 ? 'white' : 'black'; }
  isMine(id) { return id !== 'r' && this.mover(id) === this.side; }
  /** Side to move at node `id`. */
  toMove(id) { return this.nodes[id].ply % 2 === 0 ? 'white' : 'black'; }
  myTurnAt(id) { return this.toMove(id) === this.side; }

  children(id) { return (this.nodes[id]?.children || []).map((c) => this.nodes[c]); }
  mainChild(id) { const c = this.nodes[id]?.children; return c && c.length ? this.nodes[c[0]] : null; }
  isMainline(id) { for (let n = this.nodes[id]; n && n.parent; n = this.nodes[n.parent]) if (this.nodes[n.parent].children[0] !== n.id) return false; return true; }
  mainline(from = 'r') { const out = []; for (let n = this.mainChild(from); n; n = this.mainChild(n.id)) out.push(n.id); return out; }
  lineEnd(id) { let n = this.nodes[id]; while (n.children.length) n = this.nodes[n.children[0]]; return n.id; }
  leaves(from = 'r') { const out = []; this.walk((n) => { if (!n.children.length && n.id !== 'r') out.push(n.id); }, from); return out; }
  walk(fn, from = 'r') {
    const stack = [from];
    while (stack.length) {
      const id = stack.pop();
      const n = this.nodes[id];
      if (!n) continue;
      if (fn(n) === false) continue;
      for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
    }
  }
  depth() { let d = 0; this.walk((n) => { d = Math.max(d, n.ply - this.root.ply); }); return d; }

  /** Add (or find) the move `u` after `parentId`. Returns {id, created} or null if illegal. */
  addMove(parentId, u, extra = {}) {
    const parent = this.nodes[parentId];
    if (!parent) return null;
    const b = this._board(parentId);
    const m = b.parseUci(u);
    if (!m) return null;
    const canon = uciOf(m);
    for (const c of parent.children) if (this.nodes[c].uci === canon) return { id: c, created: false };
    const id = 'n' + (this.seq++).toString(36);
    this.nodes[id] = { id, parent: parentId, children: [], uci: canon, san: b.san(m), ply: parent.ply + 1, comment: '', nags: [], shapes: [], tags: [], ...extra };
    parent.children.push(id);
    this.touch();
    return { id, created: true };
  }

  /** Add a list of UCI moves; returns the id of the last node (or null on an illegal move). */
  addLine(parentId, ucis, extraFor) {
    let id = parentId;
    for (let i = 0; i < ucis.length; i++) {
      const r = this.addMove(id, ucis[i], extraFor ? extraFor(i) || {} : {});
      if (!r) return null;
      id = r.id;
    }
    return id;
  }

  deleteNode(id) {
    if (id === 'r') return;
    const n = this.nodes[id];
    if (!n) return;
    const p = this.nodes[n.parent];
    p.children = p.children.filter((c) => c !== id);
    this.walk((x) => { delete this.nodes[x.id]; this._boards.delete(x.id); this._moves.delete(x.id); }, id);
    if (!this.nodes[this.cursor]) this.cursor = n.parent;
    this.touch();
  }

  /** Move a variation one place up among its siblings (to the front = main line). */
  promote(id, toFront = false) {
    const n = this.nodes[id];
    if (!n || !n.parent) return;
    const c = this.nodes[n.parent].children;
    const i = c.indexOf(id);
    if (i <= 0) return;
    c.splice(i, 1);
    c.splice(toFront ? 0 : i - 1, 0, id);
    this.touch();
  }
  /** Make the whole path to `id` the main line. */
  makeMain(id) { for (const x of this.path(id)) this.promote(x, true); }

  /** All node ids whose position equals the one after `id` (transpositions). */
  samePosition(id) {
    if (!this._keys) {
      this._keys = new Map();
      this.walk((n) => {
        const k = this._board(n.id).key();
        if (!this._keys.has(k)) this._keys.set(k, []);
        this._keys.get(k).push(n.id);
      });
    }
    return (this._keys.get(this._board(id).key()) || []).filter((x) => x !== id);
  }
  findByKey(key) { this.samePosition('r'); return this._keys.get(key) || []; }

  stats() {
    let mine = 0, theirs = 0, comments = 0, traps = 0;
    this.walk((n) => {
      if (n.id === 'r') return;
      if (this.isMine(n.id)) mine++; else theirs++;
      if (n.comment) comments++;
      if (n.tags?.includes('trap')) traps++;
    });
    return { moves: mine + theirs, mine, theirs, lines: this.leaves().length, depth: this.depth(), comments, traps };
  }

  /** The longest common trunk: moves before the first branch. */
  trunk() { const out = []; let n = this.root; while (n.children.length === 1) { n = this.nodes[n.children[0]]; out.push(n.id); } return out; }
}

/** One training card per position where it is the repertoire side's turn and the repertoire has an answer. */
export function cardsOf(op) {
  const out = new Map();
  op.walk((n) => {
    if (n.tags?.includes('skip')) return false;
    if (!op.myTurnAt(n.id)) return;
    const kids = n.children.map((c) => op.nodes[c]).filter((c) => !c.tags?.includes('skip'));
    if (!kids.length) return;
    const b = op._board(n.id);
    const key = b.epd();
    const prev = out.get(key);
    const ucis = kids.map((k) => k.uci);
    if (prev) { for (const u of ucis) if (!prev.answers.includes(u)) prev.answers.push(u); prev.nodes.push(n.id); return; }
    out.set(key, { key, nodeId: n.id, nodes: [n.id], answers: ucis, ply: n.ply, trap: kids.some((k) => k.tags?.includes('trap')) || n.tags?.includes('trap') });
  });
  return [...out.values()];
}
