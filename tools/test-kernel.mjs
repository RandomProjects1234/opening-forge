// Kernel self-test: perft on the standard test positions, then random games
// cross-checked move-by-move against chess.js (legal moves, SAN, FEN, mate).
// Run: node tools/test-kernel.mjs
import { Board, uci, START_FEN } from '../js/core/board.js';
import { Chess } from '../vendor/chess.js/chess.js';

const PERFT = [
  [START_FEN, [20, 400, 8902, 197281]],
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238, 674624]],
  ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467, 422333]],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ['r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]],
];

let fail = 0;
const t0 = Date.now();
for (const [fen, counts] of PERFT) {
  const b = Board.fromFen(fen);
  counts.forEach((want, i) => {
    const got = b.perft(i + 1);
    if (got !== want) { fail++; console.log(`PERFT FAIL ${fen} d${i + 1}: got ${got}, want ${want}`); }
  });
}
console.log(`perft done in ${Date.now() - t0} ms`);

// random games vs chess.js
let rng = 12345;
const rand = (n) => { rng = (rng * 1103515245 + 12345) & 0x7fffffff; return rng % n; };
let plies = 0;
const t1 = Date.now();
for (let g = 0; g < 120; g++) {
  const b = Board.start();
  const c = new Chess();
  for (let ply = 0; ply < 160; ply++) {
    const mine = b.legalMoves().map((m) => ({ u: uci(m), s: b.san(m), m }));
    const theirs = c.moves({ verbose: true });
    if (mine.length !== theirs.length) { fail++; console.log('COUNT MISMATCH', b.fen(), mine.length, theirs.length); break; }
    const tset = new Map(theirs.map((x) => [x.from + x.to + (x.promotion || ''), x.san]));
    for (const x of mine) {
      if (!tset.has(x.u)) { fail++; console.log('MOVE MISMATCH', b.fen(), x.u); }
      else if (tset.get(x.u) !== x.s) { fail++; console.log('SAN MISMATCH', b.fen(), x.u, x.s, tset.get(x.u)); }
      if (b.parseSan(x.s) !== x.m) { fail++; console.log('PARSE SAN FAIL', b.fen(), x.s); }
      if (b.parseUci(x.u) !== x.m) { fail++; console.log('PARSE UCI FAIL', b.fen(), x.u); }
      if (b.parseSanFast(x.s) !== x.m) { fail++; console.log('PARSE SAN FAST FAIL', b.fen(), x.s, b.parseSanFast(x.s)); }
    }
    if (!mine.length) break;
    const pick = mine[rand(mine.length)];
    b.make(pick.m); c.move(pick.s); plies++;
    // fen match (chess.js shows the ep square only when a capture is possible, as we do)
    const a = b.fen().split(' ').slice(0, 4).join(' '), z = c.fen().split(' ').slice(0, 4).join(' ');
    if (a !== z) { fail++; console.log('FEN MISMATCH', a, '|', z); break; }
    const fresh = Board.fromFen(b.fen());
    if (fresh.hlo !== b.hlo || fresh.hhi !== b.hhi) { fail++; console.log('HASH MISMATCH', b.fen()); break; }
    if (b.isCheckmate() !== c.isCheckmate()) { fail++; console.log('MATE MISMATCH', b.fen()); }
    if (c.isGameOver()) break;
  }
}
console.log(`random games: ${plies} plies checked in ${Date.now() - t1} ms`);

// transposition: same position, same key
const p1 = Board.start(); for (const s of ['Nf3', 'Nf6', 'g3', 'g6']) p1.make(p1.parseSan(s));
const p2 = Board.start(); for (const s of ['g3', 'g6', 'Nf3', 'Nf6']) p2.make(p2.parseSan(s));
if (p1.key() !== p2.key()) { fail++; console.log('TRANSPOSITION KEY MISMATCH'); }
// SEE sanity
const s1 = Board.fromFen('1k1r4/1pp4p/p7/4p3/8/P5P1/1PP4P/2K1R3 w - - 0 1');
if (s1.see(s1.parseSan('Rxe5')) !== 100) { fail++; console.log('SEE1', s1.see(s1.parseSan('Rxe5'))); }
const s2 = Board.fromFen('1k1r3q/1ppn3p/p4b2/4p3/8/P2N2P1/1PP1R1BP/2K1Q3 w - - 0 1');
if (s2.see(s2.parseSan('Nxe5')) >= 0) { fail++; console.log('SEE2', s2.see(s2.parseSan('Nxe5'))); }

console.log(fail ? `${fail} FAILURES` : 'ALL KERNEL TESTS PASSED');
process.exit(fail ? 1 : 0);
