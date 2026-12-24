// Verifies the exact save/resume algorithm used by the UI:
// save = { fen, moves: UCI[] }; resume = replay UCI moves from a reset board.
import { Chess } from '../dist-test/src/engine.js';
const UCI = 'abcdefgh';
const uci = m => `${UCI[m.from.c]}${8 - m.from.r}${UCI[m.to.c]}${8 - m.to.r}${m.promotion ?? ''}`;
const replay = (game, u) => {
  const m = /^([a-h])([1-8])([a-h])([1-8])([qrbn])?$/.exec(u);
  if (!m) return false;
  const fc = UCI.indexOf(m[1]), fr = 8 - +m[2], tc = UCI.indexOf(m[3]), tr = 8 - +m[4];
  return !!game.move(fr, fc, tr, tc, m[5]);
};

const g = new Chess();
const seq = [[6,4,4,4],[1,4,3,4],[7,6,5,5],[0,5,3,2],[6,4,5,4]]; // 1.e4 e5 2.Nf3 Bc5 3.Bc4
const moves = [];
for (const [fr, fc, tr, tc] of seq) {
  const mv = g.move(fr, fc, tr, tc);
  if (mv) moves.push(uci(mv));
}

const g3 = new Chess();
const ok = moves.map(u => replay(g3, u)).every(Boolean);
console.log('replay ok:', ok);
console.log('fen match:', g3.toFEN() === g.toFEN());
console.log('history restored:', g3.sanHistory().join(' ') === g.sanHistory().join(' '));
process.exit(ok && g3.toFEN() === g.toFEN() ? 0 : 1);
