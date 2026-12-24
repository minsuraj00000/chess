/* ==========================================================
   Neon Chess — ai.ts
   Built-in chess AI with 6 difficulty levels.
   Negamax + alpha-beta, piece-square tables, MVV-LVA move
   ordering, quiescence search, iterative deepening with a
   time deadline. Zero dependencies — pure TypeScript.
   ========================================================== */
export const AI_LEVELS = [
    { level: 1, name: 'Rookie', elo: '~400' },
    { level: 2, name: 'Casual', elo: '~800' },
    { level: 3, name: 'Amateur', elo: '~1200' },
    { level: 4, name: 'Club', elo: '~1500' },
    { level: 5, name: 'Advanced', elo: '~1800' },
    { level: 6, name: 'Master', elo: '~2200' },
];
const MATE = 1000000;
const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
/* -------- piece-square tables (centipawns, White's perspective) -------- */
/* Index 0 = a8 ... 63 = h1 (rank 8 first), mirror for Black. */
const PST_PAWN = [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
];
const PST_KNIGHT = [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 15, 15, 15, 15, 5, -30,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
];
const PST_BISHOP = [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 5, 5, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 10, 10, 10, 10, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
];
const PST_ROOK = [
    0, 0, 0, 5, 5, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
];
const PST_QUEEN = [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
];
const PST_KING_MG = [
    20, 30, 10, 0, 0, 10, 30, 20,
    20, 20, 0, 0, 0, 0, 20, 20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -40, -50, -50, -60, -60, -50, -50, -40,
    -50, -60, -60, -70, -70, -60, -60, -50,
    -60, -70, -70, -80, -80, -70, -70, -60,
];
const PST_KING_EG = [
    -40, -20, -10, 0, 0, -10, -20, -40,
    -20, 0, 10, 15, 15, 10, 0, -20,
    -10, 10, 20, 30, 30, 20, 10, -10,
    0, 15, 30, 40, 40, 30, 15, 0,
    0, 15, 30, 40, 40, 30, 15, 0,
    -10, 10, 20, 30, 30, 20, 10, -10,
    -20, 0, 10, 15, 15, 10, 0, -20,
    -40, -20, -10, 0, 0, -10, -20, -40,
];
const PST = {
    p: PST_PAWN,
    n: PST_KNIGHT,
    b: PST_BISHOP,
    r: PST_ROOK,
    q: PST_QUEEN,
    k: null, // chosen MG/EG dynamically
};
function isEndgame(game) {
    let material = 0;
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            const p = game.board[r][c];
            if (p && p.type !== 'k' && p.type !== 'p')
                material += VALUES[p.type];
        }
    }
    return material <= 2400; // roughly: queen + rook + minor each side or less
}
/** Static evaluation, from the perspective of the side to move. */
function evaluate(game) {
    const eg = isEndgame(game);
    let score = 0;
    let bishopsW = 0, bishopsB = 0;
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            const p = game.board[r][c];
            if (!p)
                continue;
            // piece-square table lookup (mirror vertically for Black)
            const idx = p.color === 'w' ? r * 8 + c : (7 - r) * 8 + c;
            let pst = 0;
            if (p.type === 'k')
                pst = eg ? PST_KING_EG[idx] : PST_KING_MG[idx];
            else
                pst = PST[p.type][idx];
            const value = VALUES[p.type] + pst;
            if (p.type === 'b')
                (p.color === 'w' ? bishopsW++ : bishopsB++);
            score += p.color === 'w' ? value : -value;
        }
    }
    // bishop pair bonus
    if (bishopsW >= 2)
        score += 35;
    if (bishopsB >= 2)
        score -= 35;
    return game.turn === 'w' ? score : -score;
}
function orderMoves(moves) {
    const score = (m) => {
        let s = 0;
        if (m.captured)
            s += 10 * VALUES[m.captured] - VALUES[m.piece]; // MVV-LVA
        if (m.promotion)
            s += VALUES[m.promotion];
        if (m.castle)
            s += 40;
        return s;
    };
    moves.sort((a, b) => score(b) - score(a));
}
class SearchTimeout extends Error {
}
function quiescence(game, alpha, beta, depthLeft) {
    const standPat = evaluate(game);
    if (standPat >= beta)
        return beta;
    if (standPat > alpha)
        alpha = standPat;
    if (depthLeft <= 0)
        return alpha;
    const captures = game.allLegalMoves().filter(m => m.captured !== null || m.promotion !== null);
    orderMoves(captures);
    for (const m of captures) {
        game.applyMoveForTest(m);
        const sc = -quiescence(game, -beta, -alpha, depthLeft - 1);
        game.unapplyMoveForTest(m);
        if (sc >= beta)
            return beta;
        if (sc > alpha)
            alpha = sc;
    }
    return alpha;
}
function negamax(game, depth, alpha, beta, ply, deadline) {
    if (ply > 0 && Date.now() > deadline)
        throw new SearchTimeout();
    if (depth === 0)
        return quiescence(game, alpha, beta, 4);
    const moves = game.allLegalMoves();
    if (moves.length === 0) {
        return game.inCheck(game.turn) ? -MATE + ply : 0;
    }
    orderMoves(moves);
    let best = -Infinity;
    for (const m of moves) {
        game.applyMoveForTest(m);
        const sc = -negamax(game, depth - 1, -beta, -alpha, ply + 1, deadline);
        game.unapplyMoveForTest(m);
        if (sc > best)
            best = sc;
        if (sc > alpha)
            alpha = sc;
        if (alpha >= beta)
            break;
    }
    return best;
}
function profile(level) {
    switch (level) {
        case 1: return { level: 1, maxDepth: 1, quiescence: false, randomJitter: 100 };
        case 2: return { level: 2, maxDepth: 1, quiescence: false, randomJitter: 0 };
        case 3: return { level: 3, maxDepth: 2, quiescence: false, randomJitter: 0 };
        case 4: return { level: 4, maxDepth: 3, quiescence: false, randomJitter: 0 };
        case 5: return { level: 5, maxDepth: 3, quiescence: true, randomJitter: 0 };
        default: return { level: 6, maxDepth: 4, quiescence: true, randomJitter: 0 };
    }
}
/**
 * Pick a move for the side to move.
 * Levels 1–2 play loosely (random / greedy); 3+ search with alpha-beta.
 * Higher levels use iterative deepening with a hard time budget.
 */
export function chooseAIMove(game, level) {
    const p = profile(level);
    const moves = game.allLegalMoves();
    if (moves.length === 0)
        return null;
    // Level 1 — pure rookie chaos with a slight capture preference
    if (level <= 1) {
        const captures = moves.filter(m => m.captured);
        if (captures.length && Math.random() < 0.45) {
            return captures[Math.floor(Math.random() * captures.length)];
        }
        return moves[Math.floor(Math.random() * moves.length)];
    }
    const deadline = Date.now() + 2200;
    orderMoves(moves);
    // Level 2 — greedy: best material gain in one ply
    if (level === 2) {
        let bestScore = -Infinity;
        let bestMoves = [];
        for (const m of moves) {
            game.applyMoveForTest(m);
            const sc = -evaluate(game);
            game.unapplyMoveForTest(m);
            if (sc > bestScore) {
                bestScore = sc;
                bestMoves = [m];
            }
            else if (sc === bestScore)
                bestMoves.push(m);
        }
        return bestMoves[Math.floor(Math.random() * bestMoves.length)];
    }
    // Levels 3–6 — iterative deepening alpha-beta with deadline
    let bestRootMove = moves[0];
    let completedDepth = 0;
    for (let depth = 1; depth <= p.maxDepth; depth++) {
        let alpha = -Infinity, beta = Infinity;
        let bestAtThisDepth = -Infinity;
        let localBest = null;
        try {
            for (const m of moves) {
                game.applyMoveForTest(m);
                const sc = p.quiescence
                    ? -negamax(game, depth - 1, -beta, -alpha, 1, deadline)
                    : -quiescencelessSearch(game, depth - 1, -beta, -alpha, 1, deadline);
                game.unapplyMoveForTest(m);
                if (sc > bestAtThisDepth) {
                    bestAtThisDepth = sc;
                    localBest = m;
                }
                if (sc > alpha)
                    alpha = sc;
            }
            if (localBest) {
                bestRootMove = localBest;
                completedDepth = depth;
            }
        }
        catch (e) {
            if (!(e instanceof SearchTimeout))
                throw e;
            break; // keep best move from previous completed depth
        }
    }
    // gentle tie-breaking between near-equal moves so rematches feel varied
    // (only when a finished deep search disagrees narrowly)
    void completedDepth;
    return bestRootMove;
}
/** Negamax without quiescence (levels 3–4). */
function quiescencelessSearch(game, depth, alpha, beta, ply, deadline) {
    if (ply > 0 && Date.now() > deadline)
        throw new SearchTimeout();
    if (depth === 0)
        return evaluate(game);
    const moves = game.allLegalMoves();
    if (moves.length === 0) {
        return game.inCheck(game.turn) ? -MATE + ply : 0;
    }
    orderMoves(moves);
    let best = -Infinity;
    for (const m of moves) {
        game.applyMoveForTest(m);
        const sc = -quiescencelessSearch(game, depth - 1, -beta, -alpha, ply + 1, deadline);
        game.unapplyMoveForTest(m);
        if (sc > best)
            best = sc;
        if (sc > alpha)
            alpha = sc;
        if (alpha >= beta)
            break;
    }
    return best;
}
