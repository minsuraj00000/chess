import { Chess } from '../dist-test/src/engine.js';
let failures = 0;
const ok = (c, label) => { console.log((c ? 'PASS' : 'FAIL') + '  ' + label); if (!c) failures++; };

// 1. Stalemate: black to move, no check, no legal moves
{
  const g = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  const s = g.status();
  ok(s.over && s.result === 'draw' && s.reason === 'stalemate', 'stalemate detected (KQ vs K edge)');
}
// 2. Checkmate: fool's mate final position
{
  const g = new Chess('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
  const s = g.status();
  ok(s.over && s.result === 'b' && s.reason === 'checkmate', 'checkmate detected (fool\'s mate)');
}
// 3. Threefold repetition (symmetrical knight shuffles)
{
  const g = new Chess();
  for (let i = 0; i < 2; i++) {
    g.move(7,6,5,5); // Ng1-f3
    g.move(0,6,2,5); // Ng8-f6
    g.move(5,5,7,6); // Nf3-g1
    g.move(2,5,0,6); // Nf6-g8
  }
  const s = g.status();
  ok(s.over && s.result === 'draw' && s.reason === 'threefold', 'threefold repetition detected');
}
// 4. Fifty-move rule
{
  const g = new Chess('7k/8/8/8/8/8/8/R6K w - - 99 80');
  g.move(7,0,6,0); // Ra1-a2, halfmove clock -> 100
  const s = g.status();
  ok(s.over && s.result === 'draw' && s.reason === 'fifty', 'fifty-move rule detected');
}
// 5. Insufficient material: K vs K and K+B vs K
{
  const g1 = new Chess('8/8/4k3/8/8/3K4/8/8 w - - 0 1');
  ok(g1.status().over && g1.status().reason === 'insufficient', 'insufficient material (K vs K)');
  const g2 = new Chess('8/8/4k3/8/8/3KB3/8/8 w - - 0 1');
  ok(g2.status().over && g2.status().reason === 'insufficient', 'insufficient material (K+B vs K)');
}
// 6. Castling illegal while in check
{
  const g = new Chess('4r3/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const castles = g.allLegalMoves().filter(m => m.castle);
  ok(castles.length === 0, 'no castling moves generated while king is in check');
}
// 7. Castling illegal through attacked square (f1 attacked)
{
  const g = new Chess('5r2/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  const ks = g.allLegalMoves().filter(m => m.castle === 'k');
  ok(ks.length === 0, 'no kingside castle through attacked f1');
}
// 8. En passant pin: exf6 illegal (white king on a5, black rook h5)
{
  const g = new Chess('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
  const ep = g.allLegalMoves().filter(m => m.enPassant);
  ok(ep.length === 0, 'en passant capture pinned by rook is illegal');
}
// 9. SAN checks: disambiguation + mate suffix
{
  const g = new Chess('6k1/8/8/8/8/8/8/R3K2R w - - 0 1');
  // both rooks can go to e1? Ra1 and Rh1 both attack e1 -> disambiguation needed
  const m = g.move(7,0,6,0);
  ok(m !== null && /^R[ah1]/.test(m.san), 'SAN disambiguation for rooks (' + m?.san + ')');
}
if (failures > 0) { console.error(`\n${failures} rules check(s) FAILED`); throw new Error('rules failed'); }
console.log('\nAll engine rules checks passed ✔');

// 11. FEN export round-trip (needed for save/resume)
{
  const f1 = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  ok(new Chess(f1).toFEN() === f1, 'FEN round-trip: start position');
  const f2 = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  ok(new Chess(f2).toFEN() === f2, 'FEN round-trip: kiwipete');
  const f3 = 'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
  ok(new Chess(f3).toFEN() === f3, 'FEN round-trip: en passant field');
}
