// Trains the human move model: one softmax-regression weight vector per rating
// band, fitted to real moves from the Lichess sample (tools/cache/samples.jsonl).
//   node --max-old-space-size=12000 tools/train-model.mjs [perBand]
import fs from 'node:fs';
import readline from 'node:readline';
import { Board } from '../js/core/board.js';
import { moveFeatures, FEATURES, NF } from '../js/human/features.js';

const PER_BAND = +(process.argv[2] || 30000);
const NB = 5;
const data = Array.from({ length: NB }, () => []);
const rl = readline.createInterface({ input: fs.createReadStream('tools/cache/samples.jsonl') });
let seen = 0;
const t0 = Date.now();
for await (const line of rl) {
  const s = JSON.parse(line);
  if (s.speed === 'bullet' && Math.random() < 0.5) continue; // keep bullet from dominating
  if (data[s.band].length >= PER_BAND) { if (data.every((d) => d.length >= PER_BAND)) break; continue; }
  const b = Board.fromFen(s.fen);
  const { moves, rows } = moveFeatures(b, s.prev || '');
  const target = b.parseUci(s.move);
  const y = moves.indexOf(target);
  if (y < 0 || moves.length < 2) continue;
  const X = new Float32Array(rows.length * NF);
  rows.forEach((r, i) => X.set(r, i * NF));
  data[s.band].push({ X, n: rows.length, y });
  if (++seen % 10000 === 0) console.log(`${seen} samples featurized, ${((Date.now() - t0) / 1000).toFixed(0)} s`, data.map((d) => d.length).join('/'));
}
console.log('featurized', data.map((d) => d.length));

function evalSet(set, w) {
  let nll = 0, top1 = 0, top3 = 0;
  for (const { X, n, y } of set) {
    const z = new Float64Array(n);
    let mx = -1e9;
    for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < NF; j++) s += X[i * NF + j] * w[j]; z[i] = s; if (s > mx) mx = s; }
    let sum = 0; for (let i = 0; i < n; i++) sum += Math.exp(z[i] - mx);
    nll += -(z[y] - mx - Math.log(sum));
    let rank = 0; for (let i = 0; i < n; i++) if (z[i] > z[y]) rank++;
    if (rank === 0) top1++; if (rank < 3) top3++;
  }
  return { nll: nll / set.length, top1: top1 / set.length, top3: top3 / set.length };
}

const out = { features: FEATURES, bands: [], trainedOn: 'Lichess open database sample (CC0)', built: new Date().toISOString().slice(0, 10) };
for (let band = 0; band < NB; band++) {
  const all = data[band];
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  const nTest = Math.floor(all.length * 0.1);
  const test = all.slice(0, nTest), train = all.slice(nTest);
  const w = new Float64Array(NF), m = new Float64Array(NF), v = new Float64Array(NF);
  let step = 0;
  const lr = 0.03, l2 = 1e-5, B = 256;
  for (let epoch = 0; epoch < 8; epoch++) {
    for (let start = 0; start < train.length; start += B) {
      const g = new Float64Array(NF);
      const batch = train.slice(start, start + B);
      for (const { X, n, y } of batch) {
        const z = new Float64Array(n);
        let mx = -1e9;
        for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < NF; j++) s += X[i * NF + j] * w[j]; z[i] = s; if (s > mx) mx = s; }
        let sum = 0; for (let i = 0; i < n; i++) { z[i] = Math.exp(z[i] - mx); sum += z[i]; }
        for (let i = 0; i < n; i++) {
          const p = z[i] / sum - (i === y ? 1 : 0);
          if (p === 0) continue;
          for (let j = 0; j < NF; j++) g[j] += p * X[i * NF + j];
        }
      }
      step++;
      for (let j = 0; j < NF; j++) {
        const gj = g[j] / batch.length + l2 * w[j];
        m[j] = 0.9 * m[j] + 0.1 * gj; v[j] = 0.999 * v[j] + 0.001 * gj * gj;
        const mh = m[j] / (1 - 0.9 ** step), vh = v[j] / (1 - 0.999 ** step);
        w[j] -= lr * mh / (Math.sqrt(vh) + 1e-8);
      }
    }
    const ev = evalSet(test, w);
    console.log(`band ${band} epoch ${epoch}: test nll ${ev.nll.toFixed(4)} top1 ${(ev.top1 * 100).toFixed(1)}% top3 ${(ev.top3 * 100).toFixed(1)}%`);
  }
  const ev = evalSet(test, w);
  out.bands.push({ w: Array.from(w, (x) => +x.toFixed(5)), test: { n: test.length, nll: +ev.nll.toFixed(4), top1: +ev.top1.toFixed(4), top3: +ev.top3.toFixed(4) } });
}
fs.writeFileSync('data/human/model.json', JSON.stringify(out, null, 1));
console.log('saved data/human/model.json');
for (let i = 0; i < NF; i++) console.log(FEATURES[i].padEnd(16), out.bands.map((b) => b.w[i].toFixed(2).padStart(7)).join(' '));
