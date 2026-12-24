# ♞ Neon Chess

A complete, fully legal chess game — **two local players** or **vs the built-in computer** (six difficulty levels). Built with plain **HTML5, CSS3 and TypeScript**. No frameworks, no chess libraries, **zero third-party runtime code**. Every rule (castling, en passant, promotion, repetition, fifty-move rule…) is implemented from scratch in `src/engine.ts` and verified with **perft** node-count tests.

## ▶ How to play

The game is a static site — open it via any static web server (ES modules require http://, not file://):

```bash
cd chess
node tools/serve.mjs
# then open http://127.0.0.1:8137/   (ya koi bhi static file server)
```

**Home screen**
- **Two Players** — local, one screen. Enter custom names for both sides, pick a time control.
- **Vs Computer** — play White, Black or a random side against the built-in AI. Six levels:

  | # | Level | Rating | How it plays |
  |---|-------|--------|--------------|
  | 1 | Rookie | ~400 | Picks mostly random moves, occasionally grabs free material |
  | 2 | Casual | ~800 | Greedy one-ply capture hunter |
  | 3 | Amateur | ~1200 | 2-ply minimax with alpha-beta pruning |
  | 4 | Club | ~1500 | 3-ply minimax, piece-square evaluation |
  | 5 | Advanced | ~1800 | 3-ply + quiescence search (calm positions only) |
  | 6 | Master | ~2200 | 4-ply + quiescence, iterative deepening, ~2s think budget |

- **Board themes** — Neon (default), Classic, Royal, Ember. One click re-skins the whole app.
- **Resume** button — if you have an unfinished game saved (auto-saved after every move, stored in your browser via localStorage), jump straight back in with clocks, theme and move history intact.
- **Settings** (gear on the home screen or in-game) — sound effects on/off, move animation on/off, erase saved game.

Two players share one screen: **White moves first**.

**Move a piece**
- **Click** a piece to select it — legal target squares glow (cyan dot = move, magenta ring = capture). Click a target to move. `Esc` or click empty space to cancel.
- **Drag & drop** also works — grab a piece and drop it on a target square.

**On screen**
- Top & bottom **player panels**: name, captured pieces tray, material advantage (+n), "TO MOVE" chip, and a **chess clock** (optional).
- **Game status** card: whose turn it is, CHECK badge when the king is attacked, "Computer is thinking" while the AI ponders.
- **Move history**: SAN-notated move list (auto-scrolls, latest move highlighted) with a **Copy PGN** button.
- **Clocks**: pick a time control (Bullet 1′ · Blitz 3′/5′ · Rapid 10′ · Classical 15′ · Long 30′) or "No clock". Clocks start after White's first move; the side to move's flag ticks down. Flag fall loses the game.

**Special moves (all handled automatically)**
- **Castling** — move the king two squares toward the rook (O-O / O-O-O). Blocked if in check, passing through check, or castling rights are gone.
- **En passant** — when a pawn double-steps past an enemy pawn, that pawn can capture it as if it had moved one.
- **Promotion** — a pawn reaching the last rank opens a picker: queen, rook, bishop or knight (or press `1`–`4` / `Q R B N`).

**Game end & rules detected**
- Checkmate (win) · Stalemate (draw) · Fifty-move rule (draw) · Threefold repetition (draw) · Insufficient material (draw, K vs K / K+minor vs K) · Flag fall on the clock (win on time).

**Undo & restart**
- **Undo** rewinds the last round (in Vs Computer: your move + the computer's reply together) — even after the game ends.
- **New game** / **back arrow** return to the home screen (the current game is saved automatically and can be resumed). **Flip board** rotates the perspective 180°.

## 🛠 Development

Requires Node.js (for the TypeScript compiler — the only dev tool this project uses). Zero third-party packages ship with the game itself.

```bash
npm install        # the only dev tool: typescript
npm run build      # compile src/*.ts -> dist/*.js   (index.html loads dist/main.js)
npm test           # perft suite + engine rules suite + AI sanity checks (pure node)
```

### Project layout

```
index.html          — page structure: home screen, game view, settings modal
styles.css          — dark neon theme + 4 theme variants (CSS variables)
src/engine.ts       — rules engine: legal move gen, check/mate/stalemate,
                      castling, en passant, promotion, repetition, FEN support
src/ai.ts           — computer opponent: 6 levels, minimax + alpha-beta,
                      negamax, piece-square tables, move ordering, quiescence
src/main.ts         — UI controller: rendering, click & drag input, clocks,
                      Web Audio sounds, history, themes, save/resume, overlays
test/perft.ts       — move-generation verified against known node counts
test/rules.mjs      — stalemate / threefold / fifty-move / castling-in-check,
                      plus FEN round-trip checks
test/ai.mjs         — AI sanity checks (finds mate-in-1, grabs hanging queen,
                      always legal, fast enough at level 6)
tools/serve.mjs     — tiny static file server (plain Node.js, zero dependencies)
```

### Notes

- Chess piece glyphs are Unicode characters styled with CSS — no image assets.
- Sound effects are synthesized with the Web Audio API (Settings → Sound effects).
- Settings, theme, and the unfinished game persist via `localStorage` — the game is fully offline once the folder is downloaded.
- **No third-party code runs in or ships with the game** — not a single framework, chess library, font, icon pack or image. The only external tool anywhere is the TypeScript compiler used at build time.
