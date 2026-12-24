/* Perft — node-count verification of move generation.
   Expected values are the well-known published perft results. */
import { Chess, Move } from '../src/engine.js';

function perft(g: Chess, depth: number): number {
  if (depth === 0) return 1;
  let nodes = 0;
  const moves = g.allLegalMoves();
  for (const m of moves) {
    g.applyMoveForTest(m);
    nodes += perft(g, depth - 1);
    g.unapplyMoveForTest(m);
  }
  return nodes;
}

interface Case { name: string; fen: string; depth: number; expected: number }

const cases: Case[] = [
  { name: 'startpos d1', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 1, expected: 20 },
  { name: 'startpos d2', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 2, expected: 400 },
  { name: 'startpos d3', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 3, expected: 8902 },
  { name: 'startpos d4', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 4, expected: 197281 },
  { name: 'kiwipete d1', fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', depth: 1, expected: 48 },
  { name: 'kiwipete d2', fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', depth: 2, expected: 2039 },
  { name: 'kiwipete d3', fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', depth: 3, expected: 97862 },
  { name: 'kiwipete d4', fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', depth: 4, expected: 4085603 },
  { name: 'enpassant-pin d1', fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', depth: 1, expected: 14 },
  { name: 'enpassant-pin d2', fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', depth: 2, expected: 191 },
  { name: 'enpassant-pin d3', fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', depth: 3, expected: 2812 },
  { name: 'enpassant-pin d4', fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', depth: 4, expected: 43238 },
  { name: 'promotions d1', fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', depth: 1, expected: 6 },
  { name: 'promotions d2', fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', depth: 2, expected: 264 },
  { name: 'promotions d3', fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', depth: 3, expected: 9467 },
  { name: 'midgame-mixed d1', fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', depth: 1, expected: 44 },
  { name: 'midgame-mixed d2', fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', depth: 2, expected: 1486 },
  { name: 'midgame-mixed d3', fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', depth: 3, expected: 62379 },
];

let failures = 0;
for (const tc of cases) {
  const g = new Chess(tc.fen);
  const t0 = Date.now();
  const nodes = perft(g, tc.depth);
  const ms = Date.now() - t0;
  const ok = nodes === tc.expected;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${tc.name.padEnd(20)} nodes=${nodes}  expected=${tc.expected}  (${ms}ms)`);
}

if (failures > 0) {
  console.error(`\n${failures} perft case(s) FAILED`);
  throw new Error('perft failed');
} else {
  console.log('\nAll perft tests passed ✔');
}
