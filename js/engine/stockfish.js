// Stockfish 19 "lite single-threaded" (stockfish.js by Nathan Rugg, GPL-3.0)
// wrapped in a small job queue. Each Engine owns one Web Worker; an EnginePool
// spreads batch work (trap scans, move grading) over several workers while a
// separate engine runs the live analysis panel.

const ENGINE_URL = new URL('../../engine/stockfish-19-lite-single.js', import.meta.url).href;

export function parseInfo(line) {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null;
  const t = line.split(' ');
  const out = { depth: 0, multipv: 1, cp: null, mate: null, pv: [], nodes: 0, bound: null };
  for (let i = 1; i < t.length; i++) {
    const k = t[i];
    if (k === 'depth') out.depth = +t[++i];
    else if (k === 'seldepth') out.seldepth = +t[++i];
    else if (k === 'multipv') out.multipv = +t[++i];
    else if (k === 'nodes') out.nodes = +t[++i];
    else if (k === 'nps') out.nps = +t[++i];
    else if (k === 'time') out.time = +t[++i];
    else if (k === 'score') {
      const kind = t[++i], v = +t[++i];
      if (kind === 'cp') out.cp = v; else out.mate = v;
      if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') out.bound = t[++i];
    } else if (k === 'pv') { out.pv = t.slice(i + 1); break; }
  }
  return out;
}

/** Score in centipawns from the side to move's view (mates mapped to +-(10000 - n)). */
export function scoreCp(info) {
  if (!info) return 0;
  if (info.mate !== null && info.mate !== undefined) return info.mate > 0 ? 10000 - info.mate : -10000 - info.mate;
  return info.cp ?? 0;
}

let uid = 0;

export class Engine {
  constructor(opts = {}) {
    this.id = ++uid;
    this.hash = opts.hash || 32;
    this.worker = null;
    this.queue = [];
    this.current = null;
    this.ready = null;
    this.listeners = new Set();
    this.dead = false;
  }

  start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      try { this.worker = new Worker(ENGINE_URL); } catch (e) { reject(e); return; }
      let stage = 0;
      this.worker.onmessage = (e) => {
        const line = typeof e.data === 'string' ? e.data : String(e.data);
        if (stage === 0 && line === 'uciok') {
          stage = 1;
          this.send(`setoption name Hash value ${this.hash}`);
          this.send('isready');
          return;
        }
        if (stage === 1 && line === 'readyok') { stage = 2; resolve(); return; }
        if (stage === 2) this.onLine(line);
      };
      this.worker.onerror = (e) => { this.dead = true; reject(e); this._failAll(new Error('engine crashed')); };
      this.send('uci');
    });
    return this.ready;
  }

  send(cmd) { this.worker?.postMessage(cmd); }

  onLine(line) {
    const job = this.current;
    if (!job) return;
    if (line.startsWith('info ')) {
      const info = parseInfo(line);
      if (!info || info.bound) return;
      job.lines[info.multipv - 1] = info;
      if (info.multipv === 1) job.reached = info.depth;
      job.onInfo?.(job.lines.filter(Boolean), info);
    } else if (line.startsWith('bestmove')) {
      this.current = null;
      const best = line.split(' ')[1];
      const lines = job.lines.filter(Boolean);
      if (job.cancelled) job.reject(Object.assign(new Error('cancelled'), { cancelled: true, lines }));
      else job.resolve({ best: best && best !== '(none)' ? best : null, lines, depth: job.reached });
      this.pump();
    }
  }

  /**
   * Analyse a position. job = {fen, moves?, depth?, movetime?, nodes?, multipv?, searchmoves?, onInfo?}
   * Resolves {best, lines:[{depth, multipv, cp, mate, pv}], depth}. Scores are from the side to move's view.
   */
  analyse(job) {
    return new Promise((resolve, reject) => {
      if (this.dead) { reject(new Error('engine stopped')); return; }
      this.queue.push({ ...job, resolve, reject, lines: [], reached: 0, cancelled: false });
      this.start().then(() => this.pump(), reject);
    });
  }

  pump() {
    if (this.current || !this.queue.length || this.dead) return;
    const job = this.queue.shift();
    if (job.cancelled) { job.reject(Object.assign(new Error('cancelled'), { cancelled: true })); this.pump(); return; }
    this.current = job;
    this.send(`setoption name MultiPV value ${job.multipv || 1}`);
    this.send(`position fen ${job.fen}${job.moves && job.moves.length ? ' moves ' + job.moves.join(' ') : ''}`);
    let go = 'go';
    if (job.infinite) go += ' infinite';
    else {
      if (job.depth) go += ` depth ${job.depth}`;
      if (job.movetime) go += ` movetime ${job.movetime}`;
      if (job.nodes) go += ` nodes ${job.nodes}`;
      if (!job.depth && !job.movetime && !job.nodes) go += ' depth 12';
    }
    if (job.searchmoves && job.searchmoves.length) go += ' searchmoves ' + job.searchmoves.join(' ');
    this.send(go);
  }

  /** Stop the running job (it resolves with what it has, or rejects if `cancel`). */
  stop(cancel = false) {
    if (this.current) { if (cancel) this.current.cancelled = true; this.send('stop'); }
  }

  /** Drop everything queued and stop the current search. */
  cancelAll() {
    for (const j of this.queue) { j.cancelled = true; }
    const q = this.queue; this.queue = [];
    for (const j of q) j.reject(Object.assign(new Error('cancelled'), { cancelled: true }));
    this.stop(true);
  }

  newGame() { this.send('ucinewgame'); }

  /** Reject everything queued and running (the worker is gone and will never answer). */
  _failAll(err) {
    const q = this.queue; this.queue = [];
    for (const j of q) j.reject(err);
    if (this.current) { const c = this.current; this.current = null; c.reject(err); }
  }

  terminate() { this.cancelAll(); this.dead = true; this._failAll(Object.assign(new Error('cancelled'), { cancelled: true })); this.worker?.terminate(); this.worker = null; this.ready = null; }
}

/** A few engines sharing batch work, plus an eval cache. */
export class EnginePool {
  constructor(size = 2, hash = 32) {
    this.size = size;
    this.hash = hash;
    this.engines = [];
    this.cache = new Map();
    this.waiting = [];
    this.busy = new Set();
    this.generation = 0;
  }

  resize(n) {
    this.size = Math.max(1, Math.min(8, n | 0));
    while (this.engines.length > this.size) this.engines.pop().terminate();
  }

  _engine() {
    // a crashed engine is replaced instead of blocking the pool forever
    if (this.engines.some((e) => e.dead)) this.engines = this.engines.filter((e) => !e.dead);
    for (const e of this.engines) if (!this.busy.has(e)) return e;
    if (this.engines.length < this.size) { const e = new Engine({ hash: this.hash }); this.engines.push(e); return e; }
    return null;
  }

  /** Cached analysis. job as Engine.analyse; cache key covers fen, moves, depth, multipv, searchmoves. */
  async analyse(job) {
    const key = `${job.fen}|${(job.moves || []).join(' ')}|${job.depth || ''}|${job.nodes || ''}|${job.movetime || ''}|${job.multipv || 1}|${(job.searchmoves || []).join(' ')}`;
    if (!job.noCache && this.cache.has(key)) return this.cache.get(key);
    const gen = this.generation;
    const cancelled = () => Object.assign(new Error('cancelled'), { cancelled: true });
    let e = this._engine();
    while (!e) { await new Promise((r) => this.waiting.push(r)); if (gen !== this.generation || job.stale?.()) { this._next(); throw cancelled(); } e = this._engine(); }
    if (job.stale?.()) { this._next(); throw cancelled(); }
    this.busy.add(e);
    try {
      const res = await e.analyse(job);
      if (this.cache.size > 20000) this.cache.clear();
      this.cache.set(key, res);
      return res;
    } finally {
      this.busy.delete(e);
      this._next();
    }
  }

  _next() { const w = this.waiting.shift(); if (w) w(); }

  /** Cached result without running anything. */
  peek(job) {
    const key = `${job.fen}|${(job.moves || []).join(' ')}|${job.depth || ''}|${job.nodes || ''}|${job.movetime || ''}|${job.multipv || 1}|${(job.searchmoves || []).join(' ')}`;
    return this.cache.get(key) || null;
  }

  /** Cancel every running and waiting job (e.g. when the user presses Stop). */
  cancelAll() {
    this.generation++;
    for (const e of this.engines) e.cancelAll();
    const w = this.waiting; this.waiting = [];
    for (const r of w) r();
  }
}

/** Win probability (0..1) for a centipawn score, Lichess's logistic curve. */
export function winProb(cp) {
  if (cp >= 9000) return 1;
  if (cp <= -9000) return 0;
  return 1 / (1 + Math.exp(-0.00368208 * cp));
}

export function fmtScore(cp, mate) {
  if (mate !== null && mate !== undefined) return (mate > 0 ? '#' : '#-') + Math.abs(mate);
  if (cp >= 9000) return '#' + (10000 - cp);
  if (cp <= -9000) return '#-' + (10000 + cp);
  const v = cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 0 : 1);
}
