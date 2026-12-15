// Builds the bundled "what humans play" opening tree from a Lichess database
// file (database.lichess.org, CC0). Works on a partial (truncated) .pgn.zst.
//
//   node --max-old-space-size=12000 tools/build-human.mjs <file.pgn.zst> [maxGames]
//
// Outputs
//   data/human/tree.bin    binary tree: per position, per rating band, the moves
//                          real players chose and how they scored
//   data/human/meta.json   bands, game counts, source month
//   tools/cache/samples.jsonl  random positions + the move played (for training
//                          the human move model, see tools/train-model.mjs)
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { Board, uci, mvFrom, mvTo, mvPromo } from '../js/core/board.js';

const file = process.argv[2];
const MAX_GAMES = +(process.argv[3] || 1e12);
const MAX_PLY = 28;          // follow each game this deep for the tree
const EXPAND_AT = 6;         // a child position is tracked once its parent was seen this often
const MIN_GAMES = 40;        // positions kept in the output need this many games
const SAMPLE_EVERY = 12;     // one training sample per this many games
export const BANDS = [[0, 1199], [1200, 1499], [1500, 1799], [1800, 2099], [2100, 4000]];
const NB = BANDS.length;
const bandOf = (elo) => (elo < 1200 ? 0 : elo < 1500 ? 1 : elo < 1800 ? 2 : elo < 2100 ? 3 : 4);

// position entry: totals[NB], moves: Map<move, Float64Array(NB*2)> (count, score sums)
const pos = new Map();
const newEntry = () => ({ n: new Int32Array(NB), moves: new Map() });
const root = Board.start();
pos.set(root.key(), newEntry());

let games = 0, used = 0, skipped = 0, plyTotal = 0;
const speeds = {};
const samples = fs.createWriteStream('tools/cache/samples.jsonl');
let sampleCount = 0;
let rng = 987654321;
const rand = () => { rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5; return (rng >>> 0) / 4294967296; };

let hdr = {};
function onGame(movetext) {
  games++;
  const ev = hdr.Event || '';
  const speed = /UltraBullet/.test(ev) ? 'ultra' : /Bullet/.test(ev) ? 'bullet' : /Blitz/.test(ev) ? 'blitz' : /Rapid/.test(ev) ? 'rapid' : /Classical/.test(ev) ? 'classical' : /Correspondence/.test(ev) ? 'corr' : 'other';
  speeds[speed] = (speeds[speed] || 0) + 1;
  const we = +hdr.WhiteElo, be = +hdr.BlackElo;
  const res = hdr.Result === '1-0' ? 1 : hdr.Result === '0-1' ? 0 : hdr.Result === '1/2-1/2' ? 0.5 : -1;
  if (speed === 'ultra' || speed === 'corr' || speed === 'other' || !we || !be || res < 0 || /Abandoned|Rules infraction/.test(hdr.Termination || '')) { skipped++; return; }
  used++;
  const bands = [bandOf(we), bandOf(be)];
  const score = [res, 1 - res];
  const sampleThis = rand() * SAMPLE_EVERY < 1;
  const samplePly = sampleThis ? 6 + Math.floor(rand() * 50) : -1;
  const b = Board.start();
  let ply = 0, prevUci = '';
  // tokenize: skip {comments}, move numbers and the result
  const L = movetext.length;
  let i = 0;
  while (i < L) {
    const c = movetext.charCodeAt(i);
    if (c === 32) { i++; continue; }
    if (c === 123) { const j = movetext.indexOf('}', i); i = j < 0 ? L : j + 1; continue; }
    let j = i;
    while (j < L && movetext.charCodeAt(j) !== 32) j++;
    const tok = movetext.slice(i, j);
    i = j;
    const t0 = tok.charCodeAt(0);
    if (t0 >= 48 && t0 <= 57 && (tok.endsWith('.') || tok === '1-0' || tok === '0-1' || tok === '1/2-1/2')) continue;
    if (tok === '*') break;
    if (ply >= MAX_PLY && ply > samplePly) break;
    let m = b.parseSanFast(tok);
    if (!m) { m = b.parseSan(tok); if (!m) break; }
    if (ply === samplePly) {
      samples.write(JSON.stringify({ fen: b.fen(), move: uci(m), prev: prevUci, band: bands[b.stm], elo: b.stm ? be : we, ply, speed }) + '\n');
      sampleCount++;
    }
    if (ply < MAX_PLY) {
      const k = b.key();
      const e = pos.get(k);
      if (e) {
        const side = b.stm;
        const band = bands[side];
        e.n[band]++;
        let mv = e.moves.get(m & 0x7fff);
        if (!mv) { mv = new Float64Array(NB * 2); e.moves.set(m & 0x7fff, mv); }
        mv[band]++;
        mv[NB + band] += score[side];
        b.make(m);
        const ck = b.key();
        if (!pos.has(ck)) {
          let tot = 0;
          for (let q = 0; q < NB; q++) tot += e.n[q];
          if (tot >= EXPAND_AT) pos.set(ck, newEntry());
        }
      } else b.make(m);
      plyTotal++;
    } else b.make(m);
    b._undo.length = 0;
    if (ply + 1 === samplePly) prevUci = uci(m);
    ply++;
  }
}

// ------------------------------------------------------------------ streaming PGN reader
let carry = '';
let inMoves = false;
let stop = false;
function onText(text) {
  const data = carry + text;
  let start = 0;
  for (;;) {
    const nl = data.indexOf('\n', start);
    if (nl < 0) break;
    const line = data.slice(start, nl).replace(/\r$/, '');
    start = nl + 1;
    if (stop) return;
    if (line.charCodeAt(0) === 91) { // [
      if (inMoves) { inMoves = false; }
      const sp = line.indexOf(' ');
      const key = line.slice(1, sp);
      if (key === 'Event' || key === 'WhiteElo' || key === 'BlackElo' || key === 'Result' || key === 'Termination') {
        hdr[key] = line.slice(sp + 2, line.lastIndexOf('"'));
      }
    } else if (line.length > 0) {
      onGame(line);
      hdr = {};
      if (games >= MAX_GAMES) { stop = true; return; }
      if (games % 200000 === 0) {
        const mem = (process.memoryUsage().heapUsed / 1e9).toFixed(2);
        console.log(`${games} games (${used} used), ${pos.size} positions, ${sampleCount} samples, heap ${mem} GB, ${((Date.now() - T0) / 1000).toFixed(0)} s`);
      }
    }
  }
  carry = data.slice(start);
}

const T0 = Date.now();
// Lichess files use the seekable zstd layout: every 32 MB frame is preceded by a
// 12-byte skippable frame holding the next frame's compressed size.
{
  const { StringDecoder } = await import('node:string_decoder');
  const dec = new StringDecoder('utf8');
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  let off = 0;
  const head = Buffer.alloc(12);
  while (off + 12 <= size && !stop) {
    fs.readSync(fd, head, 0, 12, off);
    if (head.readUInt32LE(0) !== 0x184d2a50) { console.log('unexpected frame magic at', off); break; }
    const skipLen = head.readUInt32LE(4);
    const frameLen = head.readUInt32LE(8);
    off += 8 + skipLen;
    if (off + frameLen > size) { console.log('last frame truncated, stopping at', off); break; }
    const frame = Buffer.alloc(frameLen);
    fs.readSync(fd, frame, 0, frameLen, off);
    off += frameLen;
    let text;
    try { text = dec.write(zlib.zstdDecompressSync(frame)); } catch (e) { console.log('frame error at', off, e.message); break; }
    onText(text);
  }
  fs.closeSync(fd);
}
samples.end();
console.log(`parsed ${games} games, used ${used}, skipped ${skipped}, ${plyTotal} plies, ${pos.size} positions, ${((Date.now() - T0) / 1000).toFixed(0)} s`);
console.log('speeds', speeds);

// ------------------------------------------------------------------ write the binary tree
// record: key lo u32, key hi u32 (21 bits), nMoves u8, totals varint*NB,
//         per move: u16 (from | to << 6 | promo << 12), counts varint*NB, score u8*NB (255 = none)
const out = [];
const push8 = (v) => out.push(v & 255);
const push16 = (v) => { out.push(v & 255, (v >> 8) & 255); };
const push32 = (v) => { out.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); };
const pushVar = (v) => { v = Math.max(0, Math.round(v)); while (v >= 128) { out.push((v & 127) | 128); v = Math.floor(v / 128); } out.push(v); };
let kept = 0, keptMoves = 0;
const keys = [...pos.keys()].sort((a, b) => a - b);
const body = [];
for (const k of keys) {
  const e = pos.get(k);
  let tot = 0;
  for (let q = 0; q < NB; q++) tot += e.n[q];
  if (tot < MIN_GAMES) continue;
  const moves = [...e.moves.entries()].map(([m, c]) => {
    let n = 0; for (let q = 0; q < NB; q++) n += c[q];
    return { m, c, n };
  }).filter((x) => x.n >= 3 && x.n >= tot * 0.004).sort((a, b) => b.n - a.n).slice(0, 24);
  if (!moves.length) continue;
  kept++;
  const lo = k % 4294967296, hi = Math.floor(k / 4294967296);
  body.push({ lo, hi, e, moves });
}
push32(0x5448464f); // "OFHT"
push16(2); push8(NB); push8(0);
push32(body.length); push32(used);
for (const { lo, hi, e, moves } of body) {
  push32(lo); push32(hi);
  push8(moves.length);
  for (let q = 0; q < NB; q++) pushVar(e.n[q]);
  for (const { m, c } of moves) {
    push16((m & 0x7fff));
    for (let q = 0; q < NB; q++) pushVar(c[q]);
    for (let q = 0; q < NB; q++) push8(c[q] >= 8 ? Math.round((c[NB + q] / c[q]) * 254) : 255);
    keptMoves++;
  }
}
fs.mkdirSync('data/human', { recursive: true });
const buf = Buffer.from(out);
fs.writeFileSync('data/human/tree.bin', buf);
const gz = zlib.gzipSync(buf, { level: 9 });
fs.writeFileSync('data/human/tree.bin.gz', gz);
fs.writeFileSync('data/human/meta.json', JSON.stringify({
  source: 'Lichess open database (database.lichess.org), CC0',
  file: path.basename(file), games: used, positions: kept, moves: keptMoves,
  bands: BANDS.map(([a, b]) => ({ min: a, max: b })), maxPly: MAX_PLY, minGames: MIN_GAMES, speeds, built: new Date().toISOString().slice(0, 10),
}, null, 1));
console.log(`kept ${kept} positions, ${keptMoves} moves, ${(buf.length / 1e6).toFixed(1)} MB raw, ${(gz.length / 1e6).toFixed(1)} MB gz, ${sampleCount} samples`);
