import { Chess } from '../dist-test/src/engine.js';
import { chooseAIMove } from '../dist-test/src/ai.js';
let failures = 0;
const ok = (c, label) => { console.log((c ? 'PASS' : 'FAIL') + '  ' + label); if (!c) failures++; };

function tryAIMove(fen, level) {
  const g = new Chess(fen);
  const m = chooseAIMove(g, level);
  if (!m) return { g, san: null };
  const played = g.move(m.from.r, m.from.c, m.to.r, m.to.c, m.promotion ?? undefined);
  return { g, san: played ? played.san : null };
}
const MATE_FEN = '7k/8/6QK/8/8/8/8/8 w - - 0 1'; // Qg6 Kh6 vs Kh8 — mate in 1 (Qg7#)

// 1-4 & 7. levels 3,4,5,6 must all find the mate in one
for (const level of [3, 4, 5, 6]) {
  const { g, san } = tryAIMove(MATE_FEN, level);
  const st = g.status();
  ok(st.over && st.reason === 'checkmate', `level ${level} finds mate-in-1 (played ${san})`);
}

// 5. Level 2 greedy wins the hanging queen
{
  const g = new Chess('4k3/8/8/4q3/8/8/4Q3/4K3 w - - 0 1');
  const m = chooseAIMove(g, 2);
  ok(!!m && m.captured === 'q', `level 2 grabs the hanging queen`);
}

// 6. Level 1 returns a legal move from the start position
{
  const g = new Chess();
  const m = chooseAIMove(g, 1);
  ok(!!m, 'level 1 returns a move from the start position');
}

// 7. AI legal sanity across levels on startpos
for (let level = 1; level <= 6; level++) {
  const g = new Chess();
  const m = chooseAIMove(g, level);
  const legal = m && g.allLegalMoves().some(l =>
    l.from.r === m.from.r && l.from.c === m.from.c && l.to.r === m.to.r && l.to.c === m.to.c);
  ok(legal, `level ${level} move is legal`);
}

// 8. Speed check, level 6 from startpos (deadline guarded)
{
  const g = new Chess();
  const t0 = Date.now();
  const m = chooseAIMove(g, 6);
  const ms = Date.now() - t0;
  ok(!!m && ms < 4000, `level 6 answers within ${ms}ms (move like ${g.board ? 'ok' : ''})`);
}

if (failures > 0) { console.error(`\n${failures} AI check(s) FAILED`); throw new Error('ai failed'); }
console.log('\nAll AI checks passed ✔');
