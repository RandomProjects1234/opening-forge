// PGN in and out: variations, comments, NAGs and [%cal]/[%csl] arrows, so
// files round-trip with Lichess studies, ChessBase-style tools and En Croissant.
import { Board, START_FEN, WHITE, uci as uciOf } from '../core/board.js';
import { Opening, NAG_SYMBOL, startPlyOf } from './repertoire.js';

const SUFFIX_NAG = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 };
const BRUSH_LETTER = { G: 'green', R: 'red', B: 'blue', Y: 'yellow', O: 'orange', C: 'cyan', P: 'purple', W: 'white' };
const LETTER_OF = { green: 'G', red: 'R', blue: 'B', yellow: 'Y', orange: 'O', paleGreen: 'G', trap: 'R', engine: 'B' };

/** Pull [%cal ...] / [%csl ...] (and other [%cmd]) out of a comment. */
export function splitComment(raw) {
  const shapes = [];
  let text = String(raw || '').replace(/\[%(cal|csl)\s+([^\]]*)\]/g, (_, kind, body) => {
    for (const t of body.split(',').map((x) => x.trim()).filter(Boolean)) {
      const brush = BRUSH_LETTER[t[0]] || 'green';
      if (kind === 'cal' && /^[A-Z][a-h][1-8][a-h][1-8]$/.test(t)) shapes.push({ orig: t.slice(1, 3), dest: t.slice(3, 5), brush });
      else if (kind === 'csl' && /^[A-Z][a-h][1-8]$/.test(t)) shapes.push({ orig: t.slice(1, 3), brush });
    }
    return ' ';
  });
  text = text.replace(/\[%[a-z]+[^\]]*\]/gi, ' ').replace(/\s+/g, ' ').trim();
  return { text, shapes };
}

export function shapesToCommand(shapes) {
  const cal = [], csl = [];
  for (const s of shapes || []) {
    const L = LETTER_OF[s.brush] || 'G';
    if (s.dest && s.dest !== s.orig) cal.push(L + s.orig + s.dest);
    else if (s.orig && !s.customSvg) csl.push(L + s.orig);
  }
  return (cal.length ? `[%cal ${cal.join(',')}]` : '') + (csl.length ? `${cal.length ? ' ' : ''}[%csl ${csl.join(',')}]` : '');
}

// ------------------------------------------------------------------ parsing

/** Split a PGN file into games: [{headers, movetext}]. */
export function splitGames(text) {
  const games = [];
  const lines = String(text).replace(/\r/g, '').replace(/^﻿/, '').split('\n');
  let cur = null, inMoves = false;
  for (const line of lines) {
    const t = line.trim();
    if (!t && !cur) continue;
    const hm = /^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/.exec(t);
    if (hm && (!cur || inMoves) && !/^\[%/.test(t)) {
      if (cur && inMoves) { games.push(cur); cur = null; }
      if (!cur) { cur = { headers: {}, movetext: '' }; inMoves = false; }
      cur.headers[hm[1]] = hm[2].replace(/\\(.)/g, '$1');
      continue;
    }
    if (hm && cur && !inMoves) { cur.headers[hm[1]] = hm[2].replace(/\\(.)/g, '$1'); continue; }
    if (!cur) cur = { headers: {}, movetext: '' };
    if (t) inMoves = true;
    cur.movetext += line + '\n';
  }
  if (cur && (cur.movetext.trim() || Object.keys(cur.headers).length)) games.push(cur);
  return games;
}

function tokenize(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '{') { const j = s.indexOf('}', i + 1); out.push({ t: 'comment', v: s.slice(i + 1, j < 0 ? s.length : j) }); i = j < 0 ? s.length : j + 1; continue; }
    if (c === ';') { const j = s.indexOf('\n', i); out.push({ t: 'comment', v: s.slice(i + 1, j < 0 ? s.length : j) }); i = j < 0 ? s.length : j; continue; }
    if (c === '(' || c === ')') { out.push({ t: c }); i++; continue; }
    if (c === '$') { const m = /^\$(\d+)/.exec(s.slice(i)); if (m) { out.push({ t: 'nag', v: +m[1] }); i += m[0].length; continue; } i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    const m = /^[^\s{}();$]+/.exec(s.slice(i));
    if (!m) { i++; continue; }
    i += m[0].length;
    let w = m[0];
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(w)) { out.push({ t: 'result', v: w }); continue; }
    w = w.replace(/^\d+\.+/, '');
    if (!w || /^\.+$/.test(w)) continue;
    if (/^\d+$/.test(w)) continue;
    const sm = /^(.*?)([!?]{1,2})$/.exec(w);
    if (sm && sm[1]) { out.push({ t: 'move', v: sm[1] }); if (SUFFIX_NAG[sm[2]]) out.push({ t: 'nag', v: SUFFIX_NAG[sm[2]] }); continue; }
    if (/^[!?]{1,2}$/.test(w)) { if (SUFFIX_NAG[w]) out.push({ t: 'nag', v: SUFFIX_NAG[w] }); continue; }
    out.push({ t: 'move', v: w });
  }
  return out;
}

/** Movetext to a raw tree {children:[{san, comment, nags, shapes, children}]} (moves not yet validated). */
export function parseMovetext(text) {
  const root = { children: [], comment: '', nags: [], shapes: [] };
  let parent = root, last = null, lastParent = null, pre = '';
  const stack = [];
  for (const tok of tokenize(text)) {
    if (tok.t === 'move') {
      const node = { san: tok.v, comment: '', nags: [], shapes: [], children: [] };
      if (pre) { node.comment = pre; pre = ''; }
      parent.children.push(node);
      lastParent = parent; last = node; parent = node;
    } else if (tok.t === 'comment') {
      const { text: ct, shapes } = splitComment(tok.v);
      const target = last || (stack.length ? null : root);
      if (target) { target.comment = [target.comment, ct].filter(Boolean).join(' '); target.shapes.push(...shapes); } else pre = [pre, ct].filter(Boolean).join(' ');
    } else if (tok.t === 'nag') {
      if (last) last.nags.push(tok.v);
    } else if (tok.t === '(') {
      stack.push({ parent, last, lastParent });
      parent = lastParent || root; last = null;
    } else if (tok.t === ')') {
      const s = stack.pop();
      if (s) ({ parent, last, lastParent } = s);
    }
  }
  return root;
}

/** Parse a PGN game into an Opening. Illegal moves cut that branch (reported in warnings). */
export function gameToOpening(game, opts = {}) {
  const hd = game.headers || {};
  const startFen = hd.FEN && hd.SetUp !== '0' ? hd.FEN : START_FEN;
  let start;
  try { start = Board.fromFen(startFen); } catch { start = Board.start(); }
  const orient = (hd.Orientation || '').toLowerCase();
  const name = opts.name || [hd.Event, hd.Opening].filter((x) => x && x !== '?' && !/^casual|^rated|^\?$/i.test(x)).join(': ') || hd.Opening || (hd.White && hd.Black ? `${hd.White} vs ${hd.Black}` : 'Imported opening');
  const op = new Opening({ name: name.slice(0, 120), startFen: start.fen(), side: opts.side || (orient === 'black' ? 'black' : 'white'), source: opts.source || 'pgn' });
  const raw = parseMovetext(game.movetext || '');
  if (raw.comment) op.about = raw.comment;
  const warnings = [];
  const visit = (rawNode, parentId) => {
    for (const ch of rawNode.children) {
      const b = op.boardAt(parentId);
      const m = b.parseMove(ch.san);
      if (!m) { warnings.push(`Illegal move ${ch.san} after ${op.sans(parentId).join(' ') || 'the start'}`); continue; }
      const r = op.addMove(parentId, uciOf(m));
      const n = op.node(r.id);
      if (ch.comment) n.comment = [n.comment, ch.comment].filter(Boolean).join(' ');
      for (const g of ch.nags) if (!n.nags.includes(g)) n.nags.push(g);
      if (ch.shapes.length) n.shapes = [...n.shapes, ...ch.shapes];
      visit(ch, r.id);
    }
  };
  visit(raw, 'r');
  op.warnings = warnings;
  op.headers = hd;
  return op;
}

export function parsePgn(text, opts = {}) {
  return splitGames(text).map((g) => gameToOpening(g, opts));
}

/** Merge several games (e.g. a chapter per line) into one Opening. */
export function mergeOpenings(list, name) {
  if (!list.length) return null;
  const base = list[0].clone(false);
  if (name) base.name = name;
  for (const other of list.slice(1)) graft(base, 'r', other, 'r');
  return base;
}

/** Copy the subtree of `src` under srcId into `dst` under dstId (merging equal moves). */
export function graft(dst, dstId, src, srcId) {
  for (const c of src.node(srcId).children) {
    const sn = src.node(c);
    const r = dst.addMove(dstId, sn.uci);
    if (!r) continue;
    const dn = dst.node(r.id);
    if (sn.comment && !dn.comment.includes(sn.comment)) dn.comment = [dn.comment, sn.comment].filter(Boolean).join(' ');
    for (const g of sn.nags || []) if (!dn.nags.includes(g)) dn.nags.push(g);
    for (const s of sn.shapes || []) if (!dn.shapes.some((x) => x.orig === s.orig && x.dest === s.dest)) dn.shapes.push(s);
    for (const t of sn.tags || []) if (!dn.tags.includes(t)) dn.tags.push(t);
    if (sn.cls && !dn.cls) { dn.cls = sn.cls; dn.eval = sn.eval; }
    graft(dst, r.id, src, c);
  }
}

// ------------------------------------------------------------------ writing

const escHeader = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
const escComment = (v) => String(v ?? '').replace(/[{}]/g, (c) => (c === '{' ? '(' : ')'));

function nodeComment(n, o) {
  const parts = [];
  if (o.shapes !== false) { const sc = shapesToCommand(n.shapes); if (sc) parts.push(sc); }
  if (o.comments !== false && n.comment) parts.push(escComment(n.comment));
  if (o.evals && n.eval && n.eval.cp !== undefined) parts.push(`[%eval ${n.eval.mate ? '#' + n.eval.mate : (n.eval.cp / 100).toFixed(2)}]`);
  return parts.length ? `{${parts.join(' ')}}` : '';
}

function nagText(n, o) {
  const nags = [...(n.nags || [])];
  if (o.clsNags && n.cls) {
    const map = { brilliant: 3, great: 1, mistake: 2, blunder: 4, inaccuracy: 6, sacrifice: 5, forced: 7 };
    if (map[n.cls] && !nags.some((g) => g >= 1 && g <= 7)) nags.unshift(map[n.cls]);
  }
  return nags.map((g) => '$' + g).join(' ');
}

/** Movetext for the subtree below `fromId` (whole tree by default). */
export function movetextOf(op, fromId = 'r', o = {}) {
  const out = [];
  const push = (s) => { if (s) out.push(s); };
  const moveToken = (n, needNum) => {
    const ply = n.ply - 1;
    const num = ply % 2 === 0 ? `${ply / 2 + 1}.` : needNum ? `${(ply - 1) / 2 + 1}...` : '';
    return num + n.san;
  };
  const emit = (pid, needNum) => {
    let p = op.node(pid);
    while (p && p.children.length) {
      const [mainId, ...alts] = p.children;
      const main = op.node(mainId);
      push(moveToken(main, needNum));
      push(nagText(main, o));
      needNum = false;
      const c = nodeComment(main, o);
      if (c) { push(c); needNum = true; }
      if (o.variations !== false) {
        for (const a of alts) {
          const alt = op.node(a);
          const bits = [moveToken(alt, true), nagText(alt, o), nodeComment(alt, o)].filter(Boolean).join(' ');
          const sub = [];
          const save = out.length;
          emit(a, !!nodeComment(alt, o));
          sub.push(...out.splice(save));
          push(`(${[bits, ...sub].join(' ')})`);
          needNum = true;
        }
      }
      p = main;
    }
  };
  if (fromId === 'r' && op.root.comment && o.comments !== false) push(`{${escComment(op.root.comment)}}`);
  emit(fromId, true);
  return out.join(' ');
}

/** A whole opening as one PGN game. o: {comments, shapes, variations, evals, clsNags, headers, encroissant} */
export function toPgn(op, o = {}) {
  const hd = {
    Event: op.name,
    Site: 'Opening Forge',
    Date: new Date(op.updated || Date.now()).toISOString().slice(0, 10).replace(/-/g, '.'),
    White: op.side === 'white' ? 'Me' : '?',
    Black: op.side === 'black' ? 'Me' : '?',
    Result: '*',
    Annotator: 'Opening Forge',
    Orientation: op.side,
    ...(o.headers || {}),
  };
  if (op.startFen !== START_FEN) { hd.SetUp = '1'; hd.FEN = op.startFen; }
  const head = Object.entries(hd).map(([k, v]) => `[${k} "${escHeader(v)}"]`).join('\n');
  let mt = movetextOf(op, 'r', o);
  const pre = [op.about && o.comments !== false ? `{${escComment(op.about)}}` : '', op.mnemonic && o.comments !== false ? `{Remember: ${escComment(op.mnemonic)}}` : ''].filter(Boolean).join(' ');
  if (pre && !mt.startsWith('{')) mt = pre + ' ' + mt;
  return `${head}\n\n${wrap(mt + ' *')}\n`;
}

/** Lichess study chapters: one game per branch at the first fork (max 64). */
export function toStudyChapters(op, o = {}) {
  const trunk = op.trunk();
  const forkId = trunk.length ? trunk[trunk.length - 1] : 'r';
  const branches = op.node(forkId).children;
  if (branches.length <= 1) return [toPgn(op, o)];
  return branches.slice(0, 64).map((bid, i) => {
    const sub = new Opening({ name: op.name, side: op.side, startFen: op.startFen });
    let id = 'r';
    for (const t of trunk) { const n = op.node(t); const r = sub.addMove(id, n.uci); id = r.id; Object.assign(sub.node(id), { comment: n.comment, nags: [...n.nags], shapes: [...n.shapes] }); }
    const r = sub.addMove(id, op.node(bid).uci);
    Object.assign(sub.node(r.id), { comment: op.node(bid).comment, nags: [...op.node(bid).nags], shapes: [...op.node(bid).shapes] });
    graft(sub, r.id, op, bid);
    const label = `${op.name} ${i + 1}: ${op.sans(bid).slice(-1)[0]}`;
    return toPgn(sub, { ...o, headers: { Event: label, ChapterMode: 'gamebook' === o.mode ? 'gamebook' : 'normal' } });
  });
}

function wrap(s, width = 90) {
  const out = [];
  let line = '';
  for (const w of s.split(' ')) {
    if (line && (line + ' ' + w).length > width) { out.push(line); line = w; } else line = line ? line + ' ' + w : w;
  }
  if (line) out.push(line);
  return out.join('\n');
}

/** Single line "1.e4 e5 2.Nf3" for node `id`. */
export function lineText(op, id, from = 'r') {
  const ids = op.path(id);
  const startIdx = from === 'r' ? 0 : op.path(from).length;
  const sel = ids.slice(startIdx);
  if (!sel.length) return '';
  let out = '';
  sel.forEach((x, i) => {
    const n = op.node(x);
    const ply = n.ply - 1;
    if (ply % 2 === 0) out += (out ? ' ' : '') + `${ply / 2 + 1}.${n.san}`;
    else out += i === 0 ? `${(ply - 1) / 2 + 1}...${n.san}` : ` ${n.san}`;
  });
  return out;
}

/** Plain-text SAN list for a kernel move list. */
export function sanLine(start, moves, firstPly) {
  const b = start.clone();
  let ply = firstPly ?? startPlyOf(start.fen());
  let out = '';
  moves.forEach((m, i) => {
    const s = b.san(m);
    if (ply % 2 === 0) out += (out ? ' ' : '') + `${ply / 2 + 1}.${s}`;
    else out += i === 0 ? `${(ply - 1) / 2 + 1}...${s}` : ` ${s}`;
    b.make(m); ply++;
  });
  return out;
}

export const nagSymbols = (nags) => (nags || []).map((g) => NAG_SYMBOL[g] || '').join('');
export { WHITE };
