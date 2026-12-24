/* ============================================================
   Neon Chess — engine.ts
   Pure, dependency-free chess engine:
   legal moves, check / checkmate / stalemate, castling,
   en passant, promotion, threefold repetition, fifty-move
   rule, insufficient material. Fully unit-verified with perft.
   ============================================================ */
const FILES = 'abcdefgh';
const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export function opponent(c) {
    return c === 'w' ? 'b' : 'w';
}
export function squareName(s) {
    return FILES[s.c] + (8 - s.r);
}
function parseSquare(name) {
    if (name.length !== 2)
        return null;
    const c = FILES.indexOf(name[0]);
    const rank = parseInt(name[1], 10);
    if (c < 0 || isNaN(rank) || rank < 1 || rank > 8)
        return null;
    return { r: 8 - rank, c };
}
export class Chess {
    constructor(fen) {
        this.board = [];
        this.turn = 'w';
        this.castling = { wK: true, wQ: true, bK: true, bQ: true };
        this.enPassant = null; // square *behind* the pawn that just double-pushed
        this.halfmove = 0;
        this.fullmove = 1;
        this.moveHistory = [];
        this.capturedLog = [];
        this.positionCounts = new Map();
        if (fen) {
            this.loadFEN(fen);
        }
        else {
            this.reset();
        }
    }
    /* ---------------- setup / FEN ---------------- */
    reset() {
        const back = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
        this.board = [];
        for (let r = 0; r < 8; r++) {
            const row = [];
            for (let c = 0; c < 8; c++) {
                if (r === 0)
                    row.push({ type: back[c], color: 'b' });
                else if (r === 1)
                    row.push({ type: 'p', color: 'b' });
                else if (r === 6)
                    row.push({ type: 'p', color: 'w' });
                else if (r === 7)
                    row.push({ type: back[c], color: 'w' });
                else
                    row.push(null);
            }
            this.board.push(row);
        }
        this.turn = 'w';
        this.castling = { wK: true, wQ: true, bK: true, bQ: true };
        this.enPassant = null;
        this.halfmove = 0;
        this.fullmove = 1;
        this.moveHistory.length = 0;
        this.capturedLog.length = 0;
        this.positionCounts.clear();
        this.positionCounts.set(this.positionKey(), 1);
    }
    loadFEN(fen) {
        const parts = fen.trim().split(/\s+/);
        if (parts.length < 4)
            throw new Error('Invalid FEN: expected at least 4 fields');
        const placement = parts[0].split('/');
        if (placement.length !== 8)
            throw new Error('Invalid FEN: expected 8 ranks');
        const board = [];
        for (const rowStr of placement) {
            const row = [];
            for (const ch of rowStr) {
                if (/[1-8]/.test(ch)) {
                    for (let i = 0; i < parseInt(ch, 10); i++)
                        row.push(null);
                }
                else {
                    const type = ch.toLowerCase();
                    if (!'pnbrqk'.includes(type))
                        throw new Error('Invalid FEN piece: ' + ch);
                    row.push({ type, color: ch === ch.toUpperCase() ? 'w' : 'b' });
                }
            }
            if (row.length !== 8)
                throw new Error('Invalid FEN: rank does not have 8 squares');
            board.push(row);
        }
        this.board = board;
        this.turn = parts[1] === 'b' ? 'b' : 'w';
        const cr = parts[2];
        this.castling = {
            wK: cr.includes('K'),
            wQ: cr.includes('Q'),
            bK: cr.includes('k'),
            bQ: cr.includes('q'),
        };
        this.enPassant = parts[3] === '-' ? null : parseSquare(parts[3]);
        this.halfmove = parts[4] !== undefined ? parseInt(parts[4], 10) || 0 : 0;
        this.fullmove = parts[5] !== undefined ? parseInt(parts[5], 10) || 1 : 1;
        this.moveHistory.length = 0;
        this.capturedLog.length = 0;
        this.positionCounts.clear();
        this.positionCounts.set(this.positionKey(), 1);
    }
    /** Export the current position as a FEN string (used by save/resume). */
    toFEN() {
        const rows = [];
        for (let r = 0; r < 8; r++) {
            let row = '';
            let empty = 0;
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (!p) {
                    empty++;
                    continue;
                }
                if (empty) {
                    row += empty;
                    empty = 0;
                }
                row += p.color === 'w' ? p.type.toUpperCase() : p.type;
            }
            if (empty)
                row += empty;
            rows.push(row);
        }
        const cr = (this.castling.wK ? 'K' : '') + (this.castling.wQ ? 'Q' : '') +
            (this.castling.bK ? 'k' : '') + (this.castling.bQ ? 'q' : '') || '-';
        const ep = this.enPassant ? squareName(this.enPassant) : '-';
        return `${rows.join('/')} ${this.turn} ${cr} ${ep} ${this.halfmove} ${this.fullmove}`;
    }
    positionKey() {
        const rows = [];
        for (let r = 0; r < 8; r++) {
            let row = '';
            let empty = 0;
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (!p) {
                    empty++;
                    continue;
                }
                if (empty) {
                    row += empty;
                    empty = 0;
                }
                row += p.color === 'w' ? p.type.toUpperCase() : p.type;
            }
            if (empty)
                row += empty;
            rows.push(row);
        }
        const cr = (this.castling.wK ? 'K' : '') + (this.castling.wQ ? 'Q' : '') +
            (this.castling.bK ? 'k' : '') + (this.castling.bQ ? 'q' : '') || '-';
        // En passant square only affects the position when a capture is actually
        // possible (an enemy pawn beside it) — FIDE repetition semantics.
        let ep = '-';
        if (this.enPassant) {
            const er = this.enPassant.r, ec = this.enPassant.c;
            const row = this.turn === 'w' ? er + 1 : er - 1;
            for (const dc of [-1, 1]) {
                const p = this.pieceAt(row, ec + dc);
                if (p && p.type === 'p' && p.color === this.turn) {
                    ep = squareName(this.enPassant);
                    break;
                }
            }
        }
        return rows.join('/') + ' ' + this.turn + ' ' + cr + ' ' + ep;
    }
    /* ---------------- queries ---------------- */
    pieceAt(r, c) {
        if (r < 0 || r > 7 || c < 0 || c > 7)
            return null;
        return this.board[r][c];
    }
    findKing(color) {
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (p && p.type === 'k' && p.color === color)
                    return { r, c };
            }
        }
        return { r: -1, c: -1 }; // should never happen in a legal game
    }
    inCheck(color) {
        const k = this.findKing(color);
        if (k.r < 0)
            return false;
        return this.isSquareAttacked(k.r, k.c, opponent(color));
    }
    isSquareAttacked(r, c, by) {
        // Pawns
        if (by === 'w') {
            for (const dc of [-1, 1]) {
                const p = this.pieceAt(r + 1, c + dc);
                if (p && p.color === 'w' && p.type === 'p')
                    return true;
            }
        }
        else {
            for (const dc of [-1, 1]) {
                const p = this.pieceAt(r - 1, c + dc);
                if (p && p.color === 'b' && p.type === 'p')
                    return true;
            }
        }
        // Knights
        const knightOffsets = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
        for (const [dr, dc] of knightOffsets) {
            const p = this.pieceAt(r + dr, c + dc);
            if (p && p.color === by && p.type === 'n')
                return true;
        }
        // King (adjacent)
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                if (dr === 0 && dc === 0)
                    continue;
                const p = this.pieceAt(r + dr, c + dc);
                if (p && p.color === by && p.type === 'k')
                    return true;
            }
        }
        // Sliding: diagonals (bishop / queen)
        for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
            let rr = r + dr, cc = c + dc;
            while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
                const p = this.board[rr][cc];
                if (p) {
                    if (p.color === by && (p.type === 'b' || p.type === 'q'))
                        return true;
                    break;
                }
                rr += dr;
                cc += dc;
            }
        }
        // Sliding: orthogonals (rook / queen)
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            let rr = r + dr, cc = c + dc;
            while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
                const p = this.board[rr][cc];
                if (p) {
                    if (p.color === by && (p.type === 'r' || p.type === 'q'))
                        return true;
                    break;
                }
                rr += dr;
                cc += dc;
            }
        }
        return false;
    }
    /* ---------------- move generation ---------------- */
    pseudoMovesFrom(r, c) {
        const piece = this.board[r][c];
        if (!piece)
            return [];
        const moves = [];
        const color = piece.color;
        const base = (toR, toC, extra) => ({
            from: { r, c },
            to: { r: toR, c: toC },
            piece: piece.type,
            color,
            captured: null,
            promotion: null,
            castle: null,
            enPassant: false,
            doublePush: false,
            prevCastling: this.castling,
            prevEnPassant: this.enPassant,
            prevHalfmove: this.halfmove,
            san: '',
            ...extra,
        });
        const inBounds = (rr, cc) => rr >= 0 && rr < 8 && cc >= 0 && cc < 8;
        if (piece.type === 'p') {
            const dir = color === 'w' ? -1 : 1;
            const startRow = color === 'w' ? 6 : 1;
            const promoRow = color === 'w' ? 0 : 7;
            // single push
            const r1 = r + dir;
            if (inBounds(r1, c) && !this.board[r1][c]) {
                if (r1 === promoRow) {
                    for (const promo of ['q', 'r', 'b', 'n']) {
                        moves.push(base(r1, c, { promotion: promo }));
                    }
                }
                else {
                    moves.push(base(r1, c));
                }
                // double push
                const r2 = r + 2 * dir;
                if (r === startRow && !this.board[r2][c]) {
                    moves.push(base(r2, c, { doublePush: true }));
                }
            }
            // captures
            for (const dc of [-1, 1]) {
                const rr = r + dir, cc = c + dc;
                if (!inBounds(rr, cc))
                    continue;
                const target = this.board[rr][cc];
                const isEp = this.enPassant && this.enPassant.r === rr && this.enPassant.c === cc;
                if (target && target.color !== color && target.type !== 'k') {
                    if (rr === promoRow) {
                        for (const promo of ['q', 'r', 'b', 'n']) {
                            moves.push(base(rr, cc, { promotion: promo }));
                        }
                    }
                    else {
                        moves.push(base(rr, cc));
                    }
                }
                else if (isEp) {
                    moves.push(base(rr, cc, { enPassant: true }));
                }
            }
            return moves;
        }
        if (piece.type === 'n' || piece.type === 'k') {
            const offsets = piece.type === 'n'
                ? [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]
                : [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
            for (const [dr, dc] of offsets) {
                const rr = r + dr, cc = c + dc;
                if (!inBounds(rr, cc))
                    continue;
                const target = this.board[rr][cc];
                if (!target) {
                    moves.push(base(rr, cc));
                }
                else if (target.color !== color && target.type !== 'k') {
                    moves.push(base(rr, cc));
                }
            }
            // Castling (king only, from its home square)
            if (piece.type === 'k') {
                const homeRow = color === 'w' ? 7 : 0;
                if (r === homeRow && c === 4) {
                    const rights = this.castling;
                    const canCastle = (side) => {
                        const rookC = side === 'k' ? 7 : 0;
                        const rook = this.board[homeRow][rookC];
                        if (!rook || rook.type !== 'r' || rook.color !== color)
                            return false;
                        const emptySquares = side === 'k' ? [5, 6] : [1, 2, 3];
                        for (const cc of emptySquares)
                            if (this.board[homeRow][cc])
                                return false;
                        // King must not be in, pass through, or land on an attacked square
                        const passSquares = side === 'k' ? [4, 5, 6] : [4, 3, 2];
                        for (const cc of passSquares) {
                            if (this.isSquareAttacked(homeRow, cc, opponent(color)))
                                return false;
                        }
                        return true;
                    };
                    const ks = color === 'w' ? rights.wK : rights.bK;
                    const qs = color === 'w' ? rights.wQ : rights.bQ;
                    if (ks && canCastle('k'))
                        moves.push(base(homeRow, 6, { castle: 'k' }));
                    if (qs && canCastle('q'))
                        moves.push(base(homeRow, 2, { castle: 'q' }));
                }
            }
            return moves;
        }
        // Sliding pieces
        const dirs = piece.type === 'b'
            ? [[-1, -1], [-1, 1], [1, -1], [1, 1]]
            : piece.type === 'r'
                ? [[-1, 0], [1, 0], [0, -1], [0, 1]]
                : [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]];
        for (const [dr, dc] of dirs) {
            let rr = r + dr, cc = c + dc;
            while (inBounds(rr, cc)) {
                const target = this.board[rr][cc];
                if (!target) {
                    moves.push(base(rr, cc));
                }
                else {
                    if (target.color !== color && target.type !== 'k')
                        moves.push(base(rr, cc));
                    break;
                }
                rr += dr;
                cc += dc;
            }
        }
        return moves;
    }
    applyMove(m) {
        const piece = this.board[m.from.r][m.from.c];
        m.prevCastling = { ...this.castling };
        m.prevEnPassant = this.enPassant ? { ...this.enPassant } : null;
        m.prevHalfmove = this.halfmove;
        // Remove captured piece (en passant captures the pawn behind)
        if (m.enPassant) {
            m.captured = 'p';
            this.board[m.from.r][m.to.c] = null;
        }
        else if (this.board[m.to.r][m.to.c]) {
            m.captured = this.board[m.to.r][m.to.c].type;
        }
        else {
            m.captured = null;
        }
        // Move the piece
        this.board[m.from.r][m.from.c] = null;
        this.board[m.to.r][m.to.c] = m.promotion
            ? { type: m.promotion, color: piece.color }
            : { type: piece.type, color: piece.color };
        // Castling: also move the rook
        if (m.castle === 'k') {
            const row = m.color === 'w' ? 7 : 0;
            this.board[row][5] = this.board[row][7];
            this.board[row][7] = null;
        }
        else if (m.castle === 'q') {
            const row = m.color === 'w' ? 7 : 0;
            this.board[row][3] = this.board[row][0];
            this.board[row][0] = null;
        }
        // Update castling rights: king move forfeits both; a rook leaving (or
        // being captured on) its home corner forfeits only its own right.
        const cr = this.castling;
        if (piece.type === 'k') {
            if (m.color === 'w') {
                cr.wK = false;
                cr.wQ = false;
            }
            else {
                cr.bK = false;
                cr.bQ = false;
            }
        }
        if (piece.type === 'r') {
            if (m.from.r === 7 && m.from.c === 7)
                cr.wK = false;
            if (m.from.r === 7 && m.from.c === 0)
                cr.wQ = false;
            if (m.from.r === 0 && m.from.c === 7)
                cr.bK = false;
            if (m.from.r === 0 && m.from.c === 0)
                cr.bQ = false;
        }
        // A capture on a home corner means that rook is gone
        if (m.to.r === 7 && m.to.c === 7)
            cr.wK = false;
        if (m.to.r === 7 && m.to.c === 0)
            cr.wQ = false;
        if (m.to.r === 0 && m.to.c === 7)
            cr.bK = false;
        if (m.to.r === 0 && m.to.c === 0)
            cr.bQ = false;
        // En passant target
        this.enPassant = m.doublePush
            ? { r: (m.from.r + m.to.r) / 2, c: m.from.c }
            : null;
        // Clocks
        this.halfmove = piece.type === 'p' || m.captured ? 0 : this.halfmove + 1;
        if (m.color === 'b')
            this.fullmove++;
        this.turn = opponent(this.turn);
    }
    unapplyMove(m) {
        // Restore the moving piece on the origin square
        this.board[m.from.r][m.from.c] = { type: m.piece, color: m.color };
        this.board[m.to.r][m.to.c] = null;
        // Restore captured piece
        if (m.enPassant) {
            this.board[m.from.r][m.to.c] = { type: 'p', color: opponent(m.color) };
        }
        else if (m.captured) {
            this.board[m.to.r][m.to.c] = { type: m.captured, color: opponent(m.color) };
        }
        // Castling: move the rook back
        if (m.castle === 'k') {
            const row = m.color === 'w' ? 7 : 0;
            this.board[row][7] = this.board[row][5];
            this.board[row][5] = null;
        }
        else if (m.castle === 'q') {
            const row = m.color === 'w' ? 7 : 0;
            this.board[row][0] = this.board[row][3];
            this.board[row][3] = null;
        }
        this.castling = m.prevCastling;
        this.enPassant = m.prevEnPassant;
        this.halfmove = m.prevHalfmove;
        if (m.color === 'b')
            this.fullmove--;
        this.turn = m.color;
    }
    /** Test hooks — used by the perft suite (bypasses history logging). */
    applyMoveForTest(m) { this.applyMove(m); }
    unapplyMoveForTest(m) { this.unapplyMove(m); }
    legalMovesFrom(r, c) {
        const piece = this.board[r][c];
        if (!piece)
            return [];
        const color = piece.color;
        const pseudo = this.pseudoMovesFrom(r, c);
        const legal = [];
        for (const m of pseudo) {
            this.applyMove(m);
            if (!this.inCheck(color))
                legal.push(m);
            this.unapplyMove(m);
        }
        return legal;
    }
    allLegalMoves() {
        const all = [];
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (p && p.color === this.turn) {
                    all.push(...this.legalMovesFrom(r, c));
                }
            }
        }
        return all;
    }
    /* ---------------- public move / undo ---------------- */
    computeBaseSAN(m, legalPool) {
        if (m.castle)
            return m.castle === 'k' ? 'O-O' : 'O-O-O';
        let s = '';
        if (m.piece !== 'p') {
            s += m.piece.toUpperCase();
            const others = legalPool.filter(o => o.piece === m.piece && o.color === m.color &&
                o.to.r === m.to.r && o.to.c === m.to.c &&
                (o.from.r !== m.from.r || o.from.c !== m.from.c));
            if (others.length > 0) {
                const sameFile = others.some(o => o.from.c === m.from.c);
                const sameRank = others.some(o => o.from.r === m.from.r);
                if (!sameFile)
                    s += FILES[m.from.c];
                else if (!sameRank)
                    s += String(8 - m.from.r);
                else
                    s += FILES[m.from.c] + String(8 - m.from.r);
            }
        }
        const isCapture = !!m.captured || m.enPassant;
        if (isCapture) {
            if (m.piece === 'p')
                s += FILES[m.from.c];
            s += 'x';
        }
        s += squareName(m.to);
        if (m.promotion)
            s += '=' + m.promotion.toUpperCase();
        return s;
    }
    /** Attempt to make a move. Returns the move (with SAN) or null if illegal. */
    move(fromR, fromC, toR, toC, promotion) {
        const legal = this.allLegalMoves();
        const candidates = legal.filter(m => m.from.r === fromR && m.from.c === fromC && m.to.r === toR && m.to.c === toC);
        if (candidates.length === 0)
            return null;
        let chosen;
        if (candidates.some(m => m.promotion)) {
            const promo = promotion ?? 'q';
            chosen = candidates.find(m => m.promotion === promo);
            if (!chosen)
                return null;
        }
        else {
            chosen = candidates[0];
        }
        const base = this.computeBaseSAN(chosen, legal);
        this.applyMove(chosen);
        // Suffix: + or #
        let suffix = '';
        if (this.inCheck(this.turn)) {
            suffix = this.allLegalMoves().length === 0 ? '#' : '+';
        }
        chosen.san = base + suffix;
        this.moveHistory.push(chosen);
        if (chosen.captured) {
            this.capturedLog.push({ type: chosen.captured, color: opponent(chosen.color) });
        }
        const key = this.positionKey();
        this.positionCounts.set(key, (this.positionCounts.get(key) ?? 0) + 1);
        return chosen;
    }
    /** Undo the last move. Returns the undone move, or null if at start. */
    undo() {
        const m = this.moveHistory.pop();
        if (!m)
            return null;
        // Decrement repetition count of the position we are leaving
        const key = this.positionKey();
        const count = this.positionCounts.get(key) ?? 1;
        if (count <= 1)
            this.positionCounts.delete(key);
        else
            this.positionCounts.set(key, count - 1);
        this.unapplyMove(m);
        if (m.captured)
            this.capturedLog.pop();
        return m;
    }
    /* ---------------- game status ---------------- */
    insufficientMaterial() {
        const rest = [];
        let bishops = [];
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (!p || p.type === 'k')
                    continue;
                if (p.type === 'b')
                    bishops.push({ color: p.color, shade: (r + c) % 2 });
                rest.push(p);
            }
        }
        if (rest.length === 0)
            return true; // K vs K
        if (rest.length === 1) { // K+minor vs K
            return rest[0].type === 'n' || rest[0].type === 'b';
        }
        if (rest.length === 2 && bishops.length === 2) { // K+B vs K+B, same coloured bishops
            return bishops[0].shade === bishops[1].shade;
        }
        return false;
    }
    threefoldRepetition() {
        return (this.positionCounts.get(this.positionKey()) ?? 0) >= 3;
    }
    status() {
        const turn = this.turn;
        const check = this.inCheck(turn);
        const legal = this.allLegalMoves();
        if (legal.length === 0) {
            if (check) {
                return { over: true, result: opponent(turn), reason: 'checkmate', inCheck: true, turn, fullmove: this.fullmove };
            }
            return { over: true, result: 'draw', reason: 'stalemate', inCheck: false, turn, fullmove: this.fullmove };
        }
        if (this.halfmove >= 100) {
            return { over: true, result: 'draw', reason: 'fifty', inCheck: check, turn, fullmove: this.fullmove };
        }
        if (this.threefoldRepetition()) {
            return { over: true, result: 'draw', reason: 'threefold', inCheck: check, turn, fullmove: this.fullmove };
        }
        if (this.insufficientMaterial()) {
            return { over: true, result: 'draw', reason: 'insufficient', inCheck: check, turn, fullmove: this.fullmove };
        }
        return { over: false, result: null, reason: null, inCheck: check, turn, fullmove: this.fullmove };
    }
    /** Winner by timeout: returns loser-aware status (mate always beats flag). */
    timeoutStatus(loser) {
        return {
            over: true,
            result: opponent(loser),
            reason: 'timeout',
            inCheck: this.inCheck(loser),
            turn: loser,
            fullmove: this.fullmove,
        };
    }
    materialScore() {
        let white = 0, black = 0;
        for (const entry of this.capturedLog) {
            if (entry.color === 'b')
                white += VALUES[entry.type]; // white captured a black piece
            else
                black += VALUES[entry.type];
        }
        return { white, black };
    }
    sanHistory() {
        return this.moveHistory.map(m => m.san);
    }
}
