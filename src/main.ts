/* ==========================================================
   NEON CHESS — main.ts
   UI controller: home screen, board rendering, click & drag
   input, AI opponent (6 levels), clocks, move history,
   save/resume, settings, themes, Web Audio sounds.
   Chess rules live entirely in engine.ts (verified by perft).
   ========================================================== */

import { Chess } from './engine.js';
import { chooseAIMove, AI_LEVELS } from './ai.js';
import type { Move, Color, PieceType } from './engine.js';

const FILES = 'abcdefgh';

const GLYPH: Record<Color, Record<PieceType, string>> = {
  w: { p: '♙', n: '♘', b: '♗', r: '♖', q: '♕', k: '♔' },
  b: { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' },
};

const VALUES: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const PROMO_NAMES: Record<PieceType, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

const SETTINGS_KEY = 'neonchess.settings.v1';
const SAVE_KEY = 'neonchess.save.v1';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
}

function storageGet(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function storageSet(key: string, value: string): void {
  try { window.localStorage.setItem(key, value); } catch { /* private mode / sandbox */ }
}
function storageRemove(key: string): void {
  try { window.localStorage.removeItem(key); } catch { /* ignore */ }
}

/* ------------------- Sound engine (Web Audio) ------------------- */

class SoundFX {
  private ctx: AudioContext | null = null;
  enabled = true;

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'sine', peak = 0.14, delay = 0): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  move(): void { this.tone(540, 0.07, 'triangle', 0.18); this.tone(810, 0.06, 'sine', 0.09, 0.035); }
  capture(): void { this.tone(310, 0.09, 'square', 0.13); this.tone(155, 0.17, 'triangle', 0.2, 0.045); }
  check(): void { this.tone(880, 0.14, 'square', 0.09); this.tone(1245, 0.2, 'square', 0.08, 0.13); }
  castle(): void { this.tone(392, 0.08, 'triangle', 0.16); this.tone(587, 0.08, 'triangle', 0.16, 0.085); this.tone(784, 0.12, 'triangle', 0.14, 0.17); }
  illegal(): void { this.tone(128, 0.18, 'sawtooth', 0.09); }
  promote(): void { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.17, 'sine', 0.13, i * 0.075)); }
  start(): void { this.tone(660, 0.1, 'sine', 0.13); this.tone(990, 0.16, 'sine', 0.12, 0.1); }
  uiClick(): void { this.tone(760, 0.05, 'sine', 0.09); }
  gameOver(win: boolean): void {
    if (win) [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.13, i * 0.12));
    else [392, 330, 262].forEach((f, i) => this.tone(f, 0.26, 'sine', 0.12, i * 0.16));
  }
}

/* ------------------- Game state ------------------- */

const game = new Chess();

type GameMode = 'local' | 'ai';
type SideChoice = 'w' | 'b' | 'random';

interface Config {
  mode: GameMode;
  nameW: string;
  nameB: string;
  aiLevel: number;
  humanColor: Color;   // AI mode only; 'w' default for local
  theme: string;
  timeKey: string;     // seconds, 0 = no clock
}

interface HomePrefs {
  mode: GameMode;
  nameW: string;
  nameB: string;
  nameHuman: string;
  nameAi: string;
  aiLevel: number;
  side: SideChoice;
  timeKey: string;
  theme: string;
  sound: boolean;
  animation: boolean;
}

const DEFAULT_PREFS: HomePrefs = {
  mode: 'local',
  nameW: 'Player 1',
  nameB: 'Player 2',
  nameHuman: 'Player',
  nameAi: 'Computer',
  aiLevel: 4,
  side: 'w',
  timeKey: '300',
  theme: 'neon',
  sound: true,
  animation: true,
};

interface GameSave {
  version: 1;
  mode: GameMode;
  nameW: string;
  nameB: string;
  aiLevel: number;
  humanColor: Color;
  theme: string;
  fen: string;
  moves: string[]; // UCI list (e.g. "e2e4", "e7e8q") — replaying restores history & captured tray
  flipped: boolean;
  baseTimeMs: number;
  clocksEnabled: boolean;
  clocks: { w: number; b: number };
  clocksStarted: boolean;
}

const state = {
  config: {
    mode: 'local', nameW: 'Player 1', nameB: 'Player 2',
    aiLevel: 4, humanColor: 'w', theme: 'neon', timeKey: '300',
  } as Config,
  flipped: false,
  selected: null as { r: number; c: number } | null,
  selectedMoves: [] as Move[],
  lastMove: null as Move | null,
  baseTimeMs: 300_000,
  clocksEnabled: true,
  clocks: { w: 300_000, b: 300_000 },
  clocksStarted: false,
  gameOver: false,
  lastTick: Date.now(),
  pendingPromo: null as { fromR: number; fromC: number; toR: number; toC: number; color: Color } | null,
  aiThinking: false,
  aiToken: 0,
  inMenu: true,
  animSuppress: null as { r: number; c: number } | null,
  skipNextAnim: false,
  settings: { sound: true, animation: true, theme: 'neon' } as { sound: boolean; animation: boolean; theme: string },
};

const sfx = new SoundFX();

/* ------------------- DOM refs ------------------- */

const homeView = $<HTMLDivElement>('homeView');
const gameTopbar = $<HTMLElement>('gameTopbar');
const gameLayout = $<HTMLElement>('gameLayout');
const headerModeLabel = $<HTMLParagraphElement>('headerModeLabel');
// Decorative — the header chip row may be hidden/removed in custom markup;
// absence must never crash the game, so look it up optionally instead of throwing.
const headerModeChip = document.getElementById('headerModeChip') as HTMLSpanElement | null;
const menuBtn = $<HTMLButtonElement>('menuBtn');

const modeLocalBtn = $<HTMLButtonElement>('modeLocalBtn');
const modeAiBtn = $<HTMLButtonElement>('modeAiBtn');
const localNames = $<HTMLDivElement>('localNames');
const aiNames = $<HTMLDivElement>('aiNames');
const aiOptions = $<HTMLDivElement>('aiOptions');
const nameWhiteInput = $<HTMLInputElement>('nameWhiteInput');
const nameBlackInput = $<HTMLInputElement>('nameBlackInput');
const nameHumanInput = $<HTMLInputElement>('nameHumanInput');
const nameAiInput = $<HTMLInputElement>('nameAiInput');
const difficultyGrid = $<HTMLDivElement>('difficultyGrid');
const aiLevelReadout = $<HTMLElement>('aiLevelReadout');
const sideRow = $<HTMLDivElement>('sideRow');
const homeTimeControl = $<HTMLSelectElement>('homeTimeControl');
const themeRow = $<HTMLDivElement>('themeRow');
const startGameBtn = $<HTMLButtonElement>('startGameBtn');
const resumeBtn = $<HTMLButtonElement>('resumeBtn');
const resumeLabel = $<HTMLSpanElement>('resumeLabel');
const homeSettingsBtn = $<HTMLButtonElement>('homeSettingsBtn');

const panelTop = $<HTMLDivElement>('panelTop');
const panelBottom = $<HTMLDivElement>('panelBottom');
const boardEl = $<HTMLDivElement>('board');
const turnDot = $<HTMLSpanElement>('turnDot');
const statusText = $<HTMLSpanElement>('statusText');
const statusSub = $<HTMLDivElement>('statusSub');
const checkBadge = $<HTMLSpanElement>('checkBadge');
const historyEmpty = $<HTMLDivElement>('historyEmpty');
const historyGrid = $<HTMLDivElement>('historyGrid');
const historyScroll = $<HTMLDivElement>('historyScroll');
const copyPgnBtn = $<HTMLButtonElement>('copyPgnBtn');
const copyPgnLabel = $<HTMLSpanElement>('copyPgnLabel');
const newGameBtn = $<HTMLButtonElement>('newGameBtn');
const undoBtn = $<HTMLButtonElement>('undoBtn');
const flipBtn = $<HTMLButtonElement>('flipBtn');
const settingsBtn = $<HTMLButtonElement>('settingsBtn');
const modeNote = $<HTMLParagraphElement>('modeNote');
const promotionOverlay = $<HTMLDivElement>('promotionOverlay');
const promoChoices = $<HTMLDivElement>('promoChoices');
const gameOverOverlay = $<HTMLDivElement>('gameOverOverlay');
const gameOverGlyph = $<HTMLDivElement>('gameOverGlyph');
const gameOverTitle = $<HTMLHeadingElement>('gameOverTitle');
const gameOverSub = $<HTMLParagraphElement>('gameOverSub');
const rematchBtn = $<HTMLButtonElement>('rematchBtn');
const reviewBtn = $<HTMLButtonElement>('reviewBtn');

const settingsModal = $<HTMLDivElement>('settingsModal');
const soundToggle = $<HTMLInputElement>('soundToggle');
const animToggle = $<HTMLInputElement>('animToggle');
const eraseSaveBtn = $<HTMLButtonElement>('eraseSaveBtn');
const eraseSaveLabel = $<HTMLSpanElement>('eraseSaveLabel');
const settingsCloseBtn = $<HTMLButtonElement>('settingsCloseBtn');
const settingsDoneBtn = $<HTMLButtonElement>('settingsDoneBtn');

/* ------------------- Board construction ------------------- */

interface Cell {
  root: HTMLDivElement;
  pieceEl: HTMLSpanElement;
  coordRank: HTMLSpanElement;
  coordFile: HTMLSpanElement;
}

const cells: Cell[][] = [];

function buildBoard(): void {
  for (let r = 0; r < 8; r++) {
    const row: Cell[] = [];
    for (let c = 0; c < 8; c++) {
      const root = document.createElement('div');
      root.className = `square ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;
      root.dataset.r = String(r);
      root.dataset.c = String(c);
      root.setAttribute('role', 'gridcell');
      root.setAttribute('aria-label', FILES[c] + (8 - r));

      const coordRank = document.createElement('span');
      coordRank.className = 'coord coord-rank';
      coordRank.textContent = String(8 - r);

      const coordFile = document.createElement('span');
      coordFile.className = 'coord coord-file';
      coordFile.textContent = FILES[c];

      const pieceEl = document.createElement('span');
      pieceEl.className = 'piece';

      root.appendChild(coordRank);
      root.appendChild(coordFile);
      root.appendChild(pieceEl);
      row.push({ root, pieceEl, coordRank, coordFile });
    }
    cells.push(row);
  }
}

function displayIndex(dr: number, dc: number): { r: number; c: number } {
  return {
    r: state.flipped ? 7 - dr : dr,
    c: state.flipped ? 7 - dc : dc,
  };
}

const keyOf = (r: number, c: number): string => `${r},${c}`;

function isSelected(r: number, c: number): boolean {
  return !!state.selected && state.selected.r === r && state.selected.c === c;
}

function renderBoard(): void {
  const st = game.status();
  const checkSq = st.inCheck ? game.findKing(game.turn) : null;
  const lastFrom = state.lastMove ? keyOf(state.lastMove.from.r, state.lastMove.from.c) : null;
  const lastTo = state.lastMove ? keyOf(state.lastMove.to.r, state.lastMove.to.c) : null;

  const dotTargets = new Set<string>();
  const ringTargets = new Set<string>();
  for (const m of state.selectedMoves) {
    const k = keyOf(m.to.r, m.to.c);
    if (m.captured || m.enPassant) ringTargets.add(k);
    else dotTargets.add(k);
  }

  for (let dr = 0; dr < 8; dr++) {
    for (let dc = 0; dc < 8; dc++) {
      const { r, c } = displayIndex(dr, dc);
      const cell = cells[r][c];
      boardEl.appendChild(cell.root);

      cell.coordRank.style.visibility = dc === 0 ? 'visible' : 'hidden';
      cell.coordFile.style.visibility = dr === 7 ? 'visible' : 'hidden';

      const p = game.pieceAt(r, c);
      const suppress = state.animSuppress && state.animSuppress.r === r && state.animSuppress.c === c;
      cell.pieceEl.textContent = p && !suppress ? GLYPH[p.color][p.type] : '';
      cell.pieceEl.className = p && !suppress ? `piece piece-${p.color}` : 'piece';

      const k = keyOf(r, c);
      cell.root.classList.toggle('selected', isSelected(r, c));
      cell.root.classList.toggle('last', k === lastFrom || k === lastTo);
      cell.root.classList.toggle('dot', dotTargets.has(k));
      cell.root.classList.toggle('capture', ringTargets.has(k));
      cell.root.classList.toggle('check', !!checkSq && checkSq.r === r && checkSq.c === c);
    }
  }
}

/* ------------------- Move animation ------------------- */

function animateSlide(mv: Move, done: () => void): void {
  const p = game.pieceAt(mv.to.r, mv.to.c);
  if (!p) { done(); return; }
  const fromCell = cells[mv.from.r][mv.from.c].root.getBoundingClientRect();
  const toCell = cells[mv.to.r][mv.to.c].root.getBoundingClientRect();
  const boardRect = boardEl.getBoundingClientRect();

  const el = document.createElement('div');
  el.className = `anim-piece piece-${p.color}`;
  el.textContent = GLYPH[p.color][p.type];
  el.style.width = `${fromCell.width}px`;
  el.style.height = `${fromCell.height}px`;
  el.style.left = `${fromCell.left - boardRect.left}px`;
  el.style.top = `${fromCell.top - boardRect.top}px`;
  boardEl.appendChild(el);

  const dx = toCell.left - fromCell.left;
  const dy = toCell.top - fromCell.top;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => { el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`; });
  });

  window.setTimeout(() => {
    el.remove();
    done();
  }, 190);
}

/* ------------------- Player panels / clocks ------------------- */

let timerEls: Partial<Record<Color, HTMLDivElement>> = {};

function playerName(color: Color): string {
  return color === 'w' ? state.config.nameW : state.config.nameB;
}

function isAIColor(color: Color): boolean {
  return state.config.mode === 'ai' && color !== state.config.humanColor;
}

function renderPanels(): void {
  const topColor: Color = state.flipped ? 'w' : 'b';
  const bottomColor: Color = state.flipped ? 'b' : 'w';
  timerEls = {};
  for (const [panel, color] of [[panelTop, topColor], [panelBottom, bottomColor]] as Array<[HTMLDivElement, Color]>) {
    panel.innerHTML = panelHTML(color);
    panel.classList.toggle('active', !state.gameOver && game.turn === color && color === 'w');
    panel.classList.toggle('active-black', !state.gameOver && game.turn === color && color === 'b');
    const t = panel.querySelector<HTMLDivElement>('.timer');
    if (t) timerEls[color] = t;
  }
  renderClocks();
}

function panelHTML(color: Color): string {
  const name = playerName(color);
  const king = color === 'w' ? '♔' : '♚';
  const captured = game.capturedLog.filter(e => e.color !== color);
  captured.sort((a, b) => VALUES[b.type] - VALUES[a.type]);
  const tray = captured.length
    ? captured.map(e => `<span class="${e.color === 'w' ? 'tray-w' : 'tray-b'}">${GLYPH[e.color][e.type]}</span>`).join('')
    : '<span class="tray-empty" style="color:var(--muted);font-size:.7rem;font-family:var(--font-ui)">no captures yet</span>';

  const score = game.materialScore();
  const mine = color === 'w' ? score.white : score.black;
  const theirs = color === 'w' ? score.black : score.white;
  const diff = mine - theirs;
  const matChip = diff > 0 ? `<span class="mat-chip">+${diff}</span>` : '';

  const aiChip = isAIColor(color)
    ? `<span class="ai-chip" title="Computer · Level ${state.config.aiLevel}">LV ${state.config.aiLevel}</span>`
    : '';

  const clock = state.clocksEnabled ? formatClock(state.clocks[color]) : '∞';

  return `
    <div class="avatar avatar-${color}" aria-hidden="true">${king}</div>
    <div class="player-info">
      <div class="player-name-row">
        <span class="player-name">${escapeHtml(name)}</span>
        ${aiChip}
        <span class="turn-chip">TO MOVE</span>
        ${matChip}
      </div>
      <div class="captured-tray" aria-label="Captured pieces">${tray}</div>
    </div>
    <div class="timer" aria-label="${escapeHtml(name)} clock">${clock}</div>
  `;
}

function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 20_000) {
    const s = Math.floor(clamped / 1000);
    const tenths = Math.floor((clamped % 1000) / 100);
    return `0:${String(s).padStart(2, '0')}.${tenths}`;
  }
  const m = Math.floor(clamped / 60_000);
  const s = Math.floor((clamped % 60_000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function renderClocks(): void {
  for (const color of ['w', 'b'] as Color[]) {
    const el = timerEls[color];
    if (!el) continue;
    el.textContent = state.clocksEnabled ? formatClock(state.clocks[color]) : '∞';
    el.classList.toggle('low', state.clocksEnabled && state.clocks[color] < 20_000 && !state.gameOver);
  }
}

/* ------------------- Status card ------------------- */

function reasonText(reason: string | null, winner: Color | null, fullmove: number): { title: string; sub: string } {
  switch (reason) {
    case 'checkmate':
      return { title: `${winner === 'w' ? playerName('w') : playerName('b')} wins`, sub: `by <b>checkmate</b> on move ${fullmove}` };
    case 'timeout':
      return { title: `${winner === 'w' ? playerName('w') : playerName('b')} wins`, sub: 'on <b>time</b> — the clock ran out' };
    case 'stalemate':
      return { title: 'Draw', sub: '<b>stalemate</b> — no legal moves, not in check' };
    case 'fifty':
      return { title: 'Draw', sub: 'by the <b>fifty-move rule</b> — 100 half-moves without a pawn move or capture' };
    case 'threefold':
      return { title: 'Draw', sub: 'by <b>threefold repetition</b> — the same position occurred three times' };
    case 'insufficient':
      return { title: 'Draw', sub: 'by <b>insufficient material</b> — neither side can checkmate' };
    default:
      return { title: 'Game over', sub: '' };
  }
}

function renderStatus(): void {
  const st = game.status();
  const turnName = playerName(game.turn);

  turnDot.classList.toggle('black', game.turn === 'b');

  if (state.gameOver || st.over) {
    const winner = st.result === 'w' || st.result === 'b' ? st.result : null;
    const info = reasonText(st.reason, winner, st.fullmove);
    statusText.textContent = info.title;
    statusSub.innerHTML = info.sub;
    checkBadge.classList.add('hidden');
    return;
  }

  if (state.aiThinking) {
    statusText.textContent = `${turnName} is thinking`;
    checkBadge.classList.add('hidden');
    statusSub.innerHTML = '<span class="ai-thinking">Computer is choosing a move<i></i><i></i><i></i></span>';
    return;
  }

  statusText.textContent = `${turnName} to move`;
  checkBadge.classList.toggle('hidden', !st.inCheck);
  statusSub.innerHTML = st.inCheck
    ? `<b>Check</b> — the ${turnName.toLowerCase()} king is under attack · move ${st.fullmove}`
    : `Move ${st.fullmove} · ${game.turn === 'w' ? 'light' : 'dark'} pieces`;
}

/* ------------------- Move history ------------------- */

function renderHistory(): void {
  const sans = game.sanHistory();
  historyEmpty.classList.toggle('hidden', sans.length > 0);
  historyGrid.innerHTML = '';

  const latestIdx = sans.length - 1;
  for (let i = 0; i < sans.length; i += 2) {
    const num = document.createElement('div');
    num.className = 'mv-num';
    num.textContent = String(i / 2 + 1);
    historyGrid.appendChild(num);

    const white = document.createElement('div');
    white.className = 'mv' + (i === latestIdx ? ' latest' : '');
    white.textContent = sans[i];
    historyGrid.appendChild(white);

    const black = document.createElement('div');
    black.className = 'mv black-mv' + (i + 1 === latestIdx ? ' latest' : '');
    black.textContent = sans[i + 1] ?? '';
    historyGrid.appendChild(black);
  }
  historyScroll.scrollTop = historyScroll.scrollHeight;
}

function renderAll(): void {
  renderBoard();
  renderPanels();
  renderStatus();
  renderHistory();
}

/* ------------------- Selection & moves ------------------- */

function select(r: number, c: number): void {
  state.selected = { r, c };
  state.selectedMoves = game.legalMovesFrom(r, c);
  renderBoard();
}

function clearSelection(render = true): void {
  state.selected = null;
  state.selectedMoves = [];
  if (render) renderBoard();
}

function isHumanTurn(): boolean {
  if (state.config.mode !== 'ai') return true;
  return game.turn === state.config.humanColor;
}

function tryMoveFromTo(fromR: number, fromC: number, toR: number, toC: number): boolean {
  const candidates = game.allLegalMoves().filter(
    m => m.from.r === fromR && m.from.c === fromC && m.to.r === toR && m.to.c === toC
  );
  if (candidates.length === 0) {
    sfx.illegal();
    return false;
  }
  if (candidates.some(m => m.promotion)) {
    state.pendingPromo = { fromR, fromC, toR, toC, color: game.turn };
    openPromotion(game.turn);
    return true;
  }
  executeMove(fromR, fromC, toR, toC);
  return true;
}

function executeMove(fromR: number, fromC: number, toR: number, toC: number, promotion?: PieceType): void {
  const mv = game.move(fromR, fromC, toR, toC, promotion);
  if (!mv) {
    sfx.illegal();
    return;
  }
  performMove(mv, true);
}

/** Shared post-move pipeline for human and AI moves. */
function performMove(mv: Move, animate: boolean): void {
  state.lastMove = mv;
  state.pendingPromo = null;
  clearSelection(false);

  if (!state.clocksStarted && game.moveHistory.length === 1 && state.clocksEnabled) {
    state.clocksStarted = true;
  }
  state.lastTick = Date.now();

  saveCurrentGame();

  const st = game.status();
  if (mv.promotion) sfx.promote();
  else if (mv.castle) sfx.castle();
  else if (mv.captured) sfx.capture();
  else sfx.move();

  if (animate && state.settings.animation) {
    state.animSuppress = { r: mv.to.r, c: mv.to.c };
    renderAll();
    animateSlide(mv, () => {
      state.animSuppress = null;
      renderAll();
    });
  } else {
    renderAll();
  }

  if (st.over) {
    if (st.reason === 'checkmate') sfx.check();
    clearSavedGame();
    state.gameOver = true;
    const win = st.result === 'w' || st.result === 'b';
    window.setTimeout(() => {
      sfx.gameOver(win);
      showGameOver(st.reason, st.result, st.fullmove);
    }, 750);
  } else if (st.inCheck) {
    sfx.check();
  }

  maybeAIMove();
}

/* ------------------- AI opponent ------------------- */

function maybeAIMove(): void {
  if (state.config.mode !== 'ai' || state.gameOver) return;
  const aiColor: Color = state.config.humanColor === 'w' ? 'b' : 'w';
  if (game.turn !== aiColor) return;

  state.aiThinking = true;
  state.aiToken++;
  const token = state.aiToken;
  renderStatus();

  const thinkDelay = 380 + Math.random() * 400;
  window.setTimeout(() => {
    if (token !== state.aiToken || state.gameOver) return;
    const mv = chooseAIMove(game, state.config.aiLevel);
    state.aiThinking = false;
    if (!mv) { renderStatus(); return; }
    const played = game.move(mv.from.r, mv.from.c, mv.to.r, mv.to.c, mv.promotion ?? undefined);
    if (played) {
      performMove(played, true);
    } else {
      renderStatus();
    }
  }, thinkDelay);
}

/* ------------------- Overlays ------------------- */

function openPromotion(color: Color): void {
  promoChoices.innerHTML = '';
  const options: PieceType[] = ['q', 'r', 'b', 'n'];
  for (const t of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'promo-choice';
    btn.setAttribute('aria-label', `Promote to ${PROMO_NAMES[t]}`);
    const span = document.createElement('span');
    span.className = `piece piece-${color}`;
    span.style.fontSize = '44px';
    span.textContent = GLYPH[color][t];
    btn.appendChild(span);
    btn.addEventListener('click', () => {
      const p = state.pendingPromo;
      if (!p) return;
      promotionOverlay.classList.add('hidden');
      state.pendingPromo = null;
      executeMove(p.fromR, p.fromC, p.toR, p.toC, t);
    });
    promoChoices.appendChild(btn);
  }
  promotionOverlay.classList.remove('hidden');
}

function closePromotion(): void {
  promotionOverlay.classList.add('hidden');
  state.pendingPromo = null;
}

function showGameOver(reason: string | null, result: 'w' | 'b' | 'draw' | null, fullmove: number, timeoutLoser?: Color): void {
  state.gameOver = true;
  let winner: Color | null = null;
  if (reason === 'timeout' && timeoutLoser) winner = timeoutLoser === 'w' ? 'b' : 'w';
  else if (result === 'w' || result === 'b') winner = result;

  const isDraw = !winner;
  gameOverGlyph.textContent = isDraw ? '½' : winner === 'w' ? '♔' : '♚';
  gameOverGlyph.classList.toggle('draw', isDraw);

  if (isDraw) {
    gameOverTitle.textContent = 'Draw';
    const drawSubs: Record<string, string> = {
      stalemate: 'Stalemate — no legal moves remain.',
      fifty: 'Fifty-move rule — 100 half-moves without a capture or pawn move.',
      threefold: 'Threefold repetition — the same position occurred three times.',
      insufficient: 'Insufficient material — neither side can deliver checkmate.',
    };
    gameOverSub.textContent = drawSubs[reason ?? ''] ?? 'The game is drawn.';
  } else {
    gameOverTitle.textContent = reason === 'checkmate' ? 'Checkmate!' : reason === 'timeout' ? "Time's up!" : 'Game over';
    const by = reason === 'checkmate' ? 'by checkmate' : reason === 'timeout' ? 'on time' : '';
    gameOverSub.textContent = `${winner === 'w' ? playerName('w') : playerName('b')} wins ${by} · move ${fullmove}`.replace('  ', ' ');
  }

  gameOverOverlay.classList.remove('hidden');
  renderPanels();
  renderClocks();
  renderStatus();
}

function hideGameOver(): void {
  gameOverOverlay.classList.add('hidden');
}

/* ------------------- Save / resume ------------------- */

const UCI_FILES = 'abcdefgh';
function moveToUci(m: Move): string {
  return `${UCI_FILES[m.from.c]}${8 - m.from.r}${UCI_FILES[m.to.c]}${8 - m.to.r}${m.promotion ?? ''}`;
}
function replayUciMove(u: string): boolean {
  const m = /^([a-h])([1-8])([a-h])([1-8])([qrbn])?$/.exec(u);
  if (!m) return false;
  const fromC = UCI_FILES.indexOf(m[1]);
  const fromR = 8 - parseInt(m[2], 10);
  const toC = UCI_FILES.indexOf(m[3]);
  const toR = 8 - parseInt(m[4], 10);
  const mv = game.move(fromR, fromC, toR, toC, m[5] as PieceType | undefined);
  return !!mv;
}

function saveCurrentGame(): void {
  if (state.gameOver) return;
  try {
    const payload: GameSave = {
      version: 1,
      mode: state.config.mode,
      nameW: state.config.nameW,
      nameB: state.config.nameB,
      aiLevel: state.config.aiLevel,
      humanColor: state.config.humanColor,
      theme: state.config.theme,
      fen: game.toFEN(),
      moves: game.moveHistory.map(moveToUci),
      flipped: state.flipped,
      baseTimeMs: state.baseTimeMs,
      clocksEnabled: state.clocksEnabled,
      clocks: { ...state.clocks },
      clocksStarted: state.clocksStarted,
    };
    storageSet(SAVE_KEY, JSON.stringify(payload));
  } catch { /* storage full / blocked — saving is best-effort */ }
}

function readSavedGame(): GameSave | null {
  const raw = storageGet(SAVE_KEY);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as GameSave;
    if (data.version !== 1 || typeof data.fen !== 'string') return null;
    return data;
  } catch {
    return null;
  }
}

function clearSavedGame(): void {
  storageRemove(SAVE_KEY);
  resumeBtn.classList.add('hidden');
}

/** Called whenever the user lands on the home screen. */
function refreshResumeButton(): void {
  const saved = readSavedGame();
  if (!saved) {
    resumeBtn.classList.add('hidden');
    return;
  }
  try {
    const probe = new Chess(saved.fen);
    resumeLabel.textContent = `Resume — ${saved.mode === 'ai' ? 'vs Computer · ' : ''}move ${probe.fullmove}`;
    resumeBtn.classList.remove('hidden');
  } catch {
    storageRemove(SAVE_KEY);
    resumeBtn.classList.add('hidden');
  }
}

/* ------------------- Clock tick ------------------- */

setInterval(() => {
  if (state.inMenu || !state.clocksEnabled || !state.clocksStarted || state.gameOver) {
    state.lastTick = Date.now();
    return;
  }
  const now = Date.now();
  const dt = now - state.lastTick;
  state.lastTick = now;
  const side = game.turn;
  state.clocks[side] = Math.max(0, state.clocks[side] - dt);
  renderClocks();
  if (state.clocks[side] <= 0) {
    state.gameOver = true;
    state.aiToken++;
    clearSavedGame();
    const loser = side;
    const winner = loser === 'w' ? 'b' : 'w';
    sfx.gameOver(true);
    showGameOver('timeout', winner, game.fullmove, loser);
  }
}, 200);

/* ------------------- Pointer input: click + drag & drop ------------------- */

interface DragState {
  fromR: number;
  fromC: number;
  startX: number;
  startY: number;
  active: boolean;
  ownPiece: boolean;
  pressWasSelected: boolean;
  ghost: HTMLDivElement | null;
  hoverRoot: HTMLDivElement | null;
}

let drag: DragState | null = null;

function squareFromPoint(clientX: number, clientY: number): { r: number; c: number } | null {
  const rect = boardEl.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
  const dc = Math.floor((x / rect.width) * 8);
  const dr = Math.floor((y / rect.height) * 8);
  return displayIndex(dr, dc);
}

function removeGhost(): void {
  if (drag?.ghost) drag.ghost.remove();
  if (drag) drag.ghost = null;
}

function clearHover(): void {
  if (drag?.hoverRoot) drag.hoverRoot.classList.remove('drop-target');
  if (drag) drag.hoverRoot = null;
}

boardEl.addEventListener('pointerdown', (e: PointerEvent) => {
  if (state.gameOver || state.pendingPromo || state.inMenu) return;
  if (!isHumanTurn()) return;
  const target = squareFromPoint(e.clientX, e.clientY);
  if (!target) return;
  e.preventDefault();

  const p = game.pieceAt(target.r, target.c);
  const own = !!p && p.color === game.turn;
  const pressWasSelected = isSelected(target.r, target.c);

  drag = {
    fromR: target.r,
    fromC: target.c,
    startX: e.clientX,
    startY: e.clientY,
    active: false,
    ownPiece: own,
    pressWasSelected,
    ghost: null,
    hoverRoot: null,
  };

  if (own) select(target.r, target.c);
});

window.addEventListener('pointermove', (e: PointerEvent) => {
  if (!drag) return;

  if (!drag.active) {
    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (dist > 7 && drag.ownPiece) {
      const p = game.pieceAt(drag.fromR, drag.fromC);
      if (!p) return;
      drag.active = true;
      const ghost = document.createElement('div');
      ghost.className = `drag-piece piece-${p.color}`;
      ghost.textContent = GLYPH[p.color][p.type];
      boardEl.appendChild(ghost);
      drag.ghost = ghost;
      boardEl.style.cursor = 'grabbing';
    } else {
      return;
    }
  }

  const rect = boardEl.getBoundingClientRect();
  if (drag.ghost) {
    drag.ghost.style.left = `${e.clientX - rect.left}px`;
    drag.ghost.style.top = `${e.clientY - rect.top}px`;
  }

  const hover = squareFromPoint(e.clientX, e.clientY);
  const hoverRoot = hover ? cells[hover.r][hover.c].root : null;
  if (drag.hoverRoot && drag.hoverRoot !== hoverRoot) {
    drag.hoverRoot.classList.remove('drop-target');
    drag.hoverRoot = null;
  }
  if (hoverRoot && hoverRoot !== drag.hoverRoot) {
    const k = hover ? keyOf(hover.r, hover.c) : '';
    const isLegalTarget = state.selectedMoves.some(m => keyOf(m.to.r, m.to.c) === k);
    if (isLegalTarget) {
      hoverRoot.classList.add('drop-target');
      drag.hoverRoot = hoverRoot;
    }
  }
});

function finishDrag(e: PointerEvent): void {
  if (!drag) return;
  const target = squareFromPoint(e.clientX, e.clientY);
  const wasActive = drag.active;
  const fromR = drag.fromR, fromC = drag.fromC;
  const pressWasSelected = drag.pressWasSelected;
  clearHover();
  removeGhost();
  boardEl.style.cursor = '';
  drag = null;

  if (state.gameOver) { renderBoard(); return; }

  if (wasActive) {
    if (target && !(target.r === fromR && target.c === fromC)) {
      tryMoveFromTo(fromR, fromC, target.r, target.c);
    } else {
      renderBoard();
    }
    return;
  }

  if (!target) { clearSelection(); return; }
  const p = game.pieceAt(target.r, target.c);
  const own = !!p && p.color === game.turn;

  if (own) {
    if (pressWasSelected && isSelected(target.r, target.c)) {
      clearSelection();
    } else {
      select(target.r, target.c);
    }
    return;
  }
  if (state.selected) {
    const moved = tryMoveFromTo(state.selected.r, state.selected.c, target.r, target.c);
    if (!moved) clearSelection();
  }
}

window.addEventListener('pointerup', finishDrag);
window.addEventListener('pointercancel', () => {
  if (!drag) return;
  clearHover();
  removeGhost();
  boardEl.style.cursor = '';
  drag = null;
  renderBoard();
});

boardEl.addEventListener('contextmenu', (e) => e.preventDefault());

/* ------------------- Game flow: config, start, home ------------------- */

const THEMES = [
  { id: 'neon',    name: 'Neon',    light: '#2b3557', dark: '#151c36' },
  { id: 'classic', name: 'Classic', light: '#ececd0', dark: '#769656' },
  { id: 'royal',   name: 'Royal',   light: '#e4d6fb', dark: '#7c5cd1' },
  { id: 'ember',   name: 'Ember',   light: '#f4d8b6', dark: '#a8552f' },
];

function applyTheme(id: string): void {
  state.settings.theme = id;
  document.documentElement.dataset.theme = id;
  themeRow.querySelectorAll<HTMLButtonElement>('.theme-swatch').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.theme === id);
  });
  prefs.theme = id;
  persistPrefs();
}

function buildDifficultyGrid(): void {
  difficultyGrid.innerHTML = '';
  for (const lv of AI_LEVELS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'diff-btn';
    btn.dataset.level = String(lv.level);
    btn.setAttribute('aria-pressed', String(lv.level === prefs.aiLevel));
    btn.innerHTML = `<span class="diff-num">${lv.level}</span><span class="diff-name">${lv.name}</span><span class="diff-elo">${lv.elo}</span>`;
    btn.addEventListener('click', () => {
      prefs.aiLevel = lv.level;
      aiLevelReadout.textContent = `${lv.name} · ${lv.elo}`;
      sfx.uiClick();
      difficultyGrid.querySelectorAll<HTMLButtonElement>('.diff-btn').forEach(b => {
        const active = Number(b.dataset.level) === lv.level;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      persistPrefs();
    });
    if (lv.level === prefs.aiLevel) btn.classList.add('is-active');
    difficultyGrid.appendChild(btn);
  }
}

function buildThemeRow(): void {
  themeRow.innerHTML = '';
  for (const t of THEMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-swatch';
    btn.dataset.theme = t.id;
    btn.setAttribute('aria-label', `${t.name} theme`);
    btn.innerHTML = `
      <span class="theme-board" style="background: conic-gradient(${t.dark} 0 25%, ${t.light} 0 50%, ${t.dark} 0 75%, ${t.light} 0)"><i></i><i></i><i></i><i></i></span>
      <span class="theme-name">${t.name}</span>`;
    btn.addEventListener('click', () => { sfx.uiClick(); applyTheme(t.id); });
    themeRow.appendChild(btn);
  }
}

function syncModeUI(): void {
  const isAi = prefs.mode === 'ai';
  modeLocalBtn.classList.toggle('is-active', !isAi);
  modeAiBtn.classList.toggle('is-active', isAi);
  modeLocalBtn.setAttribute('aria-pressed', String(!isAi));
  modeAiBtn.setAttribute('aria-pressed', String(isAi));
  localNames.classList.toggle('hidden', isAi);
  aiNames.classList.toggle('hidden', !isAi);
  aiOptions.classList.toggle('hidden', !isAi);
}

function setMode(mode: GameMode): void {
  prefs.mode = mode;
  sfx.uiClick();
  syncModeUI();
  persistPrefs();
}

function persistPrefs(): void {
  prefs.timeKey = homeTimeControl.value;
  storageSet(SETTINGS_KEY, JSON.stringify(prefs));
}

function loadPrefs(): HomePrefs {
  const raw = storageGet(SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_PREFS };
  try {
    const data = JSON.parse(raw) as Partial<HomePrefs>;
    return { ...DEFAULT_PREFS, ...data };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

const prefs: HomePrefs = loadPrefs();

function applyPrefsToUI(): void {
  nameWhiteInput.value = prefs.nameW;
  nameBlackInput.value = prefs.nameB;
  nameHumanInput.value = prefs.nameHuman;
  nameAiInput.value = prefs.nameAi;
  homeTimeControl.value = prefs.timeKey;
  sideRow.querySelectorAll<HTMLButtonElement>('.side-btn').forEach(b => {
    b.classList.toggle('is-active', b.dataset.side === prefs.side);
  });
  document.documentElement.dataset.theme = prefs.theme;
  buildDifficultyGrid();
  syncModeUI();
}

function resolveSide(): Color {
  if (prefs.side === 'random') return Math.random() < 0.5 ? 'w' : 'b';
  return prefs.side;
}

function resetClocks(): void {
  state.clocks = { w: state.baseTimeMs, b: state.baseTimeMs };
  state.clocksStarted = false;
  state.lastTick = Date.now();
}

function startGame(fromSave: GameSave | null): void {
  state.aiToken++;
  state.gameOver = false;
  state.aiThinking = false;
  state.inMenu = false;

  if (fromSave) {
    state.config = {
      mode: fromSave.mode,
      nameW: fromSave.nameW,
      nameB: fromSave.nameB,
      aiLevel: fromSave.aiLevel,
      humanColor: fromSave.humanColor,
      theme: fromSave.theme,
      timeKey: String(Math.floor(fromSave.baseTimeMs / 1000)),
    };
    applyTheme(fromSave.theme);
    // Replay the move list to restore history, captured pieces and repetition state.
    // Falls back to the raw FEN if anything doesn't parse (history lost, position intact).
    let replayed = false;
    if (Array.isArray(fromSave.moves) && fromSave.moves.length > 0) {
      game.reset();
      replayed = fromSave.moves.every(replayUciMove);
      if (!replayed) game.loadFEN(fromSave.fen);
    } else {
      game.loadFEN(fromSave.fen);
    }
    state.flipped = fromSave.flipped;
    state.baseTimeMs = fromSave.baseTimeMs;
    state.clocksEnabled = fromSave.clocksEnabled;
    state.clocks = { ...fromSave.clocks };
    state.clocksStarted = fromSave.clocksStarted;
    const hist = game.moveHistory;
    state.lastMove = hist.length ? hist[hist.length - 1] : null;
  } else {
    const human = nameHumanInput.value.trim() || 'Player';
    const aiName = nameAiInput.value.trim() || 'Computer';
    const resolvedSide: Color = prefs.mode === 'ai' ? resolveSide() : 'w';

    if (prefs.mode === 'local') {
      state.config = {
        mode: 'local',
        nameW: nameWhiteInput.value.trim() || 'Player 1',
        nameB: nameBlackInput.value.trim() || 'Player 2',
        aiLevel: prefs.aiLevel,
        humanColor: 'w',
        theme: prefs.theme,
        timeKey: homeTimeControl.value,
      };
    } else {
      state.config = {
        mode: 'ai',
        nameW: resolvedSide === 'w' ? human : aiName,
        nameB: resolvedSide === 'b' ? human : aiName,
        aiLevel: prefs.aiLevel,
        humanColor: resolvedSide,
        theme: prefs.theme,
        timeKey: homeTimeControl.value,
      };
    }
    state.flipped = false;
    state.baseTimeMs = parseInt(state.config.timeKey, 10) * 1000;
    state.clocksEnabled = state.baseTimeMs > 0;
    game.reset();
    resetClocks();
    state.lastMove = null;
    clearSavedGame();
  }

  state.selected = null;
  state.selectedMoves = [];
  state.pendingPromo = null;
  state.animSuppress = null;
  state.lastTick = Date.now();

  hideGameOver();
  promotionOverlay.classList.add('hidden');

  // header mode label
  if (state.config.mode === 'ai') {
    const level = AI_LEVELS.find(l => l.level === state.config.aiLevel)!;
    headerModeLabel.textContent = `Vs Computer · ${level.name} (${level.elo})`;
    if (headerModeChip) headerModeChip.textContent = `CPU LEVEL ${state.config.aiLevel}`;
    modeNote.textContent = 'You move, then the computer answers. Undo rewinds a full round (you + computer).';
  } else {
    headerModeLabel.textContent = 'Local two-player · pure chess';
    if (headerModeChip) headerModeChip.textContent = '2 PLAYER';
    modeNote.textContent = "Clocks start after White's first move. Undo works anytime — even after the game ends.";
  }

  homeView.classList.add('hidden');
  gameTopbar.classList.remove('hidden');
  gameLayout.classList.remove('hidden');

  renderAll();
  sfx.start();
  saveCurrentGame();

  // If the computer opens as White, let it move
  window.setTimeout(() => maybeAIMove(), fromSave ? 350 : 650);
}

function showHome(): void {
  state.aiToken++;
  state.aiThinking = false;
  state.inMenu = true;
  saveCurrentGame(); // freeze clock context; resume re-reads it
  refreshResumeButton();
  gameLayout.classList.add('hidden');
  gameTopbar.classList.add('hidden');
  homeView.classList.remove('hidden');
}

/* ------------------- Settings modal ------------------- */

function openSettings(): void {
  soundToggle.checked = state.settings.sound;
  animToggle.checked = state.settings.animation;
  settingsModal.classList.remove('hidden');
  sfx.uiClick();
}

function closeSettings(): void {
  settingsModal.classList.add('hidden');
  sfx.uiClick();
}

function persistSettingsOnly(): void {
  prefs.sound = state.settings.sound;
  prefs.animation = state.settings.animation;
  storageSet(SETTINGS_KEY, JSON.stringify(prefs));
}

/* ------------------- Buttons & controls ------------------- */

newGameBtn.addEventListener('click', () => { sfx.uiClick(); showHome(); });
menuBtn.addEventListener('click', () => { sfx.uiClick(); showHome(); });
startGameBtn.addEventListener('click', () => { sfx.uiClick(); startGame(null); });
resumeBtn.addEventListener('click', () => {
  const saved = readSavedGame();
  if (saved) { sfx.start(); startGame(saved); }
});
modeLocalBtn.addEventListener('click', () => setMode('local'));
modeAiBtn.addEventListener('click', () => setMode('ai'));

for (const input of [nameWhiteInput, nameBlackInput, nameHumanInput, nameAiInput]) {
  input.addEventListener('input', persistPrefs);
}

sideRow.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.side-btn');
  if (!btn) return;
  prefs.side = btn.dataset.side as SideChoice;
  sfx.uiClick();
  sideRow.querySelectorAll<HTMLButtonElement>('.side-btn').forEach(b => {
    b.classList.toggle('is-active', b === btn);
  });
  persistPrefs();
});

homeTimeControl.addEventListener('change', persistPrefs);

undoBtn.addEventListener('click', () => {
  state.aiToken++;
  state.aiThinking = false;
  // In AI mode, rewind a full round (computer + human) so it is the human's turn
  if (state.config.mode === 'ai') {
    do {
      if (!game.undo()) break;
    } while (game.moveHistory.length > 0 && game.turn !== state.config.humanColor);
  } else {
    game.undo();
  }
  state.gameOver = false;
  state.pendingPromo = null;
  hideGameOver();
  promotionOverlay.classList.add('hidden');
  state.selected = null;
  state.selectedMoves = [];
  const hist = game.moveHistory;
  state.lastMove = hist.length ? hist[hist.length - 1] : null;
  if (hist.length === 0) resetClocks();
  // If a flag fell, an undo must revive the clocks — otherwise the next
  // tick would re-flag instantly and the game could never resume.
  if (state.clocksEnabled && (state.clocks.w <= 0 || state.clocks.b <= 0)) {
    state.clocks = { w: state.baseTimeMs, b: state.baseTimeMs };
    state.clocksStarted = false;
  }
  saveCurrentGame();
  renderAll();
  sfx.move();
  maybeAIMove(); // if the computer has the move again (e.g. AI opened as White)
});

flipBtn.addEventListener('click', () => {
  state.flipped = !state.flipped;
  clearSelection(false);
  saveCurrentGame();
  renderAll();
  sfx.uiClick();
});

settingsBtn.addEventListener('click', openSettings);
homeSettingsBtn.addEventListener('click', openSettings);
settingsCloseBtn.addEventListener('click', closeSettings);
settingsDoneBtn.addEventListener('click', closeSettings);
settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) closeSettings();
});

soundToggle.addEventListener('change', () => {
  state.settings.sound = soundToggle.checked;
  sfx.enabled = state.settings.sound;
  persistSettingsOnly();
  if (sfx.enabled) sfx.uiClick();
});

animToggle.addEventListener('change', () => {
  state.settings.animation = animToggle.checked;
  persistSettingsOnly();
  sfx.uiClick();
});

eraseSaveBtn.addEventListener('click', () => {
  clearSavedGame();
  eraseSaveLabel.textContent = 'Saved game erased ✓';
  sfx.illegal();
  window.setTimeout(() => { eraseSaveLabel.textContent = 'Erase saved game'; }, 1800);
});

copyPgnBtn.addEventListener('click', () => {
  const sans = game.sanHistory();
  const st = game.status();
  const resultToken = st.over ? (st.result === 'w' ? '1-0' : st.result === 'b' ? '0-1' : '1/2-1/2') : '*';

  let pgn = '';
  for (let i = 0; i < sans.length; i += 2) {
    pgn += `${i / 2 + 1}. ${sans[i]}${sans[i + 1] ? ' ' + sans[i + 1] : ''} `;
  }
  pgn = (pgn + resultToken).trim();

  const done = (ok: boolean) => {
    copyPgnLabel.textContent = ok ? 'Copied!' : 'Failed';
    window.setTimeout(() => { copyPgnLabel.textContent = 'PGN'; }, 1600);
  };

  if (!pgn || sans.length === 0) { done(false); return; }

  const fallback = (): boolean => {
    try {
      const ta = document.createElement('textarea');
      ta.value = pgn;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  };

  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(pgn).then(() => done(true)).catch(() => done(fallback()));
  } else {
    done(fallback());
  }
});

rematchBtn.addEventListener('click', () => { sfx.uiClick(); startGame(null); });
reviewBtn.addEventListener('click', () => gameOverOverlay.classList.add('hidden'));

promotionOverlay.addEventListener('click', (e) => {
  if (e.target === promotionOverlay) closePromotion();
});

window.addEventListener('keydown', (e: KeyboardEvent) => {
  if (state.pendingPromo) {
    const map: Record<string, PieceType> = { q: 'q', r: 'r', b: 'b', n: 'n', '1': 'q', '2': 'r', '3': 'b', '4': 'n' };
    const key = e.key.toLowerCase();
    if (key === 'escape') { closePromotion(); return; }
    const promo = map[key];
    if (promo) {
      const p = state.pendingPromo;
      promotionOverlay.classList.add('hidden');
      state.pendingPromo = null;
      executeMove(p.fromR, p.fromC, p.toR, p.toC, promo);
    }
    return;
  }
  if (e.key === 'Escape' && !settingsModal.classList.contains('hidden')) {
    closeSettings();
    return;
  }
  if (e.key === 'Escape') clearSelection();
});

/* ------------------- Init ------------------- */

buildBoard();
buildThemeRow();
// restore settings (theme applied instantly, even on home)
state.settings.sound = prefs.sound;
state.settings.animation = prefs.animation;
state.settings.theme = prefs.theme;
sfx.enabled = prefs.sound;
document.documentElement.dataset.theme = prefs.theme;
applyPrefsToUI();
applyTheme(prefs.theme);
refreshResumeButton();
renderAll();
