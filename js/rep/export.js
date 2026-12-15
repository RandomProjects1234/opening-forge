// Exports: PGN, En Croissant repertoire, Lichess study chapters, JSON backup,
// a standalone HTML lesson / cheat sheet, and share links.
import { toPgn, toStudyChapters, lineText } from './pgn.js';
import { cardsOf } from './repertoire.js';
import { download, esc } from '../ui/dom.js';
import { makeZip } from '../util/zip.js';
import { settings } from '../settings.js';
import { boardColors, pieceUrl, boardSvg } from '../ui/themes.js';
import { CLS } from '../ui/board.js';
import { NAG_SYMBOL } from './repertoire.js';
import { nameAt } from './openings.js';

export const safeName = (s) => String(s || 'opening').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'opening';

export function exportPgn(op, o = {}) {
  download(safeName(op.name) + '.pgn', toPgn(op, { clsNags: true, ...o }), 'application/x-chess-pgn');
}

/** En Croissant reads a repertoire as NAME.pgn + NAME.info side by side in its documents folder. */
export function exportEnCroissant(op) {
  const base = safeName(op.name);
  const zip = makeZip([
    { name: base + '.pgn', data: toPgn(op, { clsNags: true }) },
    { name: base + '.info', data: JSON.stringify({ type: 'repertoire', tags: op.tags || [] }) },
  ]);
  download(base + ' (En Croissant).zip', zip);
}

export function exportStudy(op) {
  const chapters = toStudyChapters(op, { clsNags: true });
  download(safeName(op.name) + ' (Lichess study).pgn', chapters.join('\n\n'), 'application/x-chess-pgn');
  return chapters.length;
}

export function exportJson(ops) {
  const list = Array.isArray(ops) ? ops : [ops];
  const data = JSON.stringify({ app: 'Opening Forge', version: 1, exported: new Date().toISOString(), openings: list.map((o) => o.toJSON()) }, null, 1);
  download((list.length === 1 ? safeName(list[0].name) : 'Opening Forge backup') + '.json', data, 'application/json');
}

// ------------------------------------------------------------------ share links

const b64url = (bytes) => {
  // chunked: spreading a big array into fromCharCode overflows the stack
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function deflate(text) {
  const cs = new CompressionStream('deflate-raw');
  const buf = await new Response(new Blob([text]).stream().pipeThrough(cs)).arrayBuffer();
  return new Uint8Array(buf);
}
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  return new Response(new Blob([bytes]).stream().pipeThrough(ds)).text();
}

export async function shareLink(op) {
  const pgn = toPgn(op, { evals: false });
  const data = b64url(await deflate(pgn));
  return `${location.origin}${location.pathname}#/share/${data}`;
}
export async function readShare(data) { return inflate(unb64url(data)); }

// ------------------------------------------------------------------ diagrams

let pieceCache = null;
async function pieceData() {
  const key = settings.pieceSet;
  if (pieceCache?.key === key) return pieceCache.map;
  const map = {};
  await Promise.all(['white', 'black'].flatMap((c) => ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'].map(async (r) => {
    const url = pieceUrl(key, c, r);
    try {
      const blob = await fetch(url).then((x) => x.blob());
      map[c[0] + r] = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    } catch { map[c[0] + r] = ''; }
  })));
  pieceCache = { key, map };
  return map;
}

const ROLE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** Static SVG diagram of a position (pieces embedded as data URLs). */
export function diagramSvg(fen, orientation, pieces, opts = {}) {
  const { light, dark } = boardColors();
  const flip = orientation === 'black';
  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" class="dg">`;
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) out += `<rect x="${f}" y="${r}" width="1" height="1" fill="${(r + f) % 2 ? dark : light}"/>`;
  const xy = (sq) => { const fi = sq.charCodeAt(0) - 97, ra = sq.charCodeAt(1) - 49; return flip ? [7 - fi, ra] : [fi, 7 - ra]; };
  if (opts.last) for (const sq of [opts.last.slice(0, 2), opts.last.slice(2, 4)]) { const [x, y] = xy(sq); out += `<rect x="${x}" y="${y}" width="1" height="1" fill="rgba(155,199,0,.41)"/>`; }
  fen.split(' ')[0].split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += +ch; continue; }
      const c = ch === ch.toUpperCase() ? 'w' : 'b';
      const x = flip ? 7 - f : f, y = flip ? 7 - i : i;
      const href = pieces[c + ROLE[ch.toLowerCase()]];
      if (href) out += `<image href="${href}" x="${x}" y="${y}" width="1" height="1"/>`;
      f++;
    }
  });
  for (const a of opts.arrows || []) {
    if (!a.dest) continue;
    const [x1, y1] = xy(a.orig), [x2, y2] = xy(a.dest);
    const col = { green: '#15781B', red: '#882020', blue: '#003088', yellow: '#e68f00', orange: '#e06a00' }[a.brush] || '#15781B';
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
    const ex = x2 + 0.5 - ux * 0.32, ey = y2 + 0.5 - uy * 0.32;
    out += `<line x1="${x1 + 0.5}" y1="${y1 + 0.5}" x2="${ex}" y2="${ey}" stroke="${col}" stroke-width=".16" opacity=".8" stroke-linecap="round"/>`;
    out += `<polygon points="${x2 + 0.5 - ux * 0.05},${y2 + 0.5 - uy * 0.05} ${ex - uy * 0.2},${ey + ux * 0.2} ${ex + uy * 0.2},${ey - ux * 0.2}" fill="${col}" opacity=".8"/>`;
  }
  return out + '</svg>';
}

// ------------------------------------------------------------------ lesson

/** A self-contained HTML lesson: intro, cheat sheet, every line with notes and diagrams. */
export async function lessonHtml(op) {
  const pieces = await pieceData();
  const side = op.side;
  const cards = cardsOf(op);
  const leaves = op.leaves();
  const moveHtml = (id) => {
    const n = op.node(id);
    const ply = n.ply - 1;
    const mine = op.isMine(id);
    const nags = (n.nags || []).map((g) => NAG_SYMBOL[g] || '').join('');
    const badge = n.cls && CLS[n.cls] && !['good', 'excellent', 'best', 'book'].includes(n.cls) ? `<sup class="b" style="background:${CLS[n.cls].color}">${esc(CLS[n.cls].sym)}</sup>` : '';
    return { num: ply % 2 === 0 ? `${ply / 2 + 1}.` : `${(ply - 1) / 2 + 1}…`, white: ply % 2 === 0, html: `<span class="${mine ? 'me' : 'them'}">${esc(n.san)}${esc(nags)}${badge}</span>` };
  };
  let linesHtml = '';
  leaves.forEach((leaf, li) => {
    const path = op.path(leaf);
    const named = nameAt(op.boardAt(leaf)) || null;
    let text = '';
    let prevWhite = false, needNum = true;
    const diagrams = [];
    path.forEach((id, i) => {
      const n = op.node(id);
      const m = moveHtml(id);
      text += (m.white || needNum ? `<span class="n">${m.white ? m.num : m.num}</span>` : '') + m.html + ' ';
      needNum = false;
      if (n.comment) { text += `<span class="c">${esc(n.comment)}</span> `; needNum = true; }
      if (n.tags?.includes('trap') || n.tags?.includes('key') || ['brilliant', 'great'].includes(n.cls) || i === path.length - 1) diagrams.push(id);
      prevWhite = m.white;
    });
    void prevWhite;
    const dg = diagrams.slice(-3).map((id) => `<figure>${diagramSvg(op.boardAt(id).fen(), side, pieces, { last: op.node(id).uci, arrows: op.node(id).shapes })}<figcaption>after ${esc(lineText(op, id).split(' ').slice(-1)[0])}</figcaption></figure>`).join('');
    linesHtml += `<section><h3>Line ${li + 1}${named ? `: ${esc(named.name)}` : ''}</h3><p class="mt">${text}</p><div class="dgs">${dg}</div></section>`;
  });
  const cheat = cards.sort((a, b) => a.ply - b.ply).map((c) => {
    const id = c.nodeId;
    const line = lineText(op, id) || 'Start';
    const ans = c.answers.map((u) => { const kid = op.node(id).children.map((k) => op.node(k)).find((k) => k.uci === u); return kid ? kid.san : u; }).join(' / ');
    return `<tr><td>${esc(line)}</td><td><b>${esc(ans)}</b></td></tr>`;
  }).join('');
  const { light, dark } = boardColors();
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(op.name)}: lesson</title>
<style>
body{font:15px/1.6 "Segoe UI",system-ui,sans-serif;max-width:980px;margin:0 auto;padding:30px 22px 60px;color:#1d2230;background:#fbfaf7}
h1{font-size:30px;margin:0 0 4px}h2{margin-top:36px;border-bottom:2px solid ${dark};padding-bottom:4px}h3{margin:26px 0 6px}
.sub{color:#5b6274;margin-bottom:18px}.mn{background:${light};border-left:5px solid ${dark};padding:10px 14px;border-radius:8px;font-weight:600}
.mt{line-height:1.9}.n{color:#8a90a0;margin-right:3px}.me{font-weight:800;color:#1d2230}.them{color:#3e4558}.c{color:#4b6b4b;font-style:italic}
sup.b{display:inline-block;color:#fff;font-size:10px;font-weight:900;border-radius:9px;padding:0 5px;margin-left:2px}
.dgs{display:flex;gap:14px;flex-wrap:wrap}figure{margin:0;width:220px}figure svg{width:220px;height:220px;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,.2)}figcaption{font-size:12px;color:#6b7180;text-align:center}
table{border-collapse:collapse;width:100%;font-size:14px}td{border-bottom:1px solid #e4e1d8;padding:6px 8px}td:last-child{white-space:nowrap}
.foot{margin-top:40px;font-size:12px;color:#8a90a0}@media print{section{break-inside:avoid}body{background:#fff}}
</style></head><body>
<h1>${esc(op.name)}</h1><div class="sub">${side === 'white' ? 'White' : 'Black'} repertoire · ${cards.length} moves to know · ${leaves.length} lines</div>
${op.about ? `<p>${esc(op.about)}</p>` : ''}${op.mnemonic ? `<p class="mn">Remember: ${esc(op.mnemonic)}</p>` : ''}
<figure style="width:300px">${diagramSvg(op.boardAt(op.trunk().slice(-1)[0] || 'r').fen(), side, pieces, {})}<figcaption>The starting point</figcaption></figure>
<h2>Cheat sheet</h2><table>${cheat}</table>
<h2>Every line</h2>${linesHtml}
<div class="foot">Made with Opening Forge. Bold moves are yours. Board diagrams use the ${esc(settings.pieceSet)} piece set (see the Credits page for licenses).</div>
</body></html>`;
}

export async function exportLesson(op) {
  download(safeName(op.name) + ' (lesson).html', await lessonHtml(op), 'text/html');
}

export { boardSvg };
