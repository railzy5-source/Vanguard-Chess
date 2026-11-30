/**
 * Vanguard Chess Coach - Main Application Orchestrator
 * Connects Chess logic, Stockfish Engine, Interactive Board, Coach Naomi, and LocalStorage.
 */

import { Chess } from 'chess.js';
import { ChessEngine } from './engine.js';
import { ChessBoardUI } from './board.js';
import { CoachNaomi } from './coach.js';
import { Storage } from './storage.js';
import { ChessClock } from './clock.js';
import { OPENINGS_DATABASE, OpeningExplorer } from './openingBook.js';
import { MoveClassifier } from './classifier.js';
import { ToyController } from './toy.js';
import { FactsEngine } from './factsEngine.js';
import { LLMCoach } from './llmCoach.js';
import {
  parsePgnToHistory,
  classifyMoveHistory,
  isMaterialSacrifice
} from './moveAnalysis.js';

function getPieceSvg(pieceKey, style = 'cburnett') {
  const symbols = {
    'wP': '♙', 'wN': '♘', 'wB': '♗', 'wR': '♖', 'wQ': '♕', 'wK': '♔',
    'bP': '♟', 'bN': '♞', 'bB': '♝', 'bR': '♜', 'bQ': '♛', 'bK': '♚'
  };
  const isWhite = pieceKey.startsWith('w');
  const symbol = symbols[pieceKey] || '♟';
  const colorStyle = isWhite
    ? 'color: #f8fafc; text-shadow: 0 1px 2px rgba(0,0,0,0.9);'
    : 'color: #0f172a; text-shadow: 0 1px 2px rgba(255,255,255,0.6);';
  return `<span style="${colorStyle}" class="text-base font-bold leading-none select-none inline-flex items-center justify-center w-full h-full">${symbol}</span>`;
}

class VanguardChessApp {
  constructor() {
    window.app = this;
    this.game = new Chess();
    this.engine = new ChessEngine();
    this.coach = new CoachNaomi();
    this.settings = Storage.getSettings();
    this.toy = new ToyController();
    
    // Initialize LLM Coach
    this.llmCoach = new LLMCoach();

    // Refutation Simulation Mode State
    this.refutationMode = false;
    this.refutationGameBackupFen = null;
    this.refutationGameBackupHistory = [];
    this.refutationGameBackupPly = 0;

    // Sandbox Calculation Mode State
    this.sandboxMode = false;
    this.sandboxBackupFen = null;
    this.sandboxBackupHistory = [];
    this.sandboxBackupPly = 0;
    this.sandboxMoves = [];

    // Lesson practice (play the better move) + daily puzzles
    this.lessonPracticeMode = false;
    this.lessonPractice = null; // { fenBefore, bestUci, bestMoveSan, backupFen, ... }
    this.activePuzzle = null;

    // Centralized Game State
    this.state = {
      moveHistory: [],
      currentPlyIndex: 0,
      playerColor: 'white',
      gameActive: true,
      isAiThinking: false,
      isFullscreen: false,
      playerAccuracyScores: [],
      moveClassCounts: { brilliant: 0, great: 0, best: 0, excellent: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
      openingIndex: 0,
      openingPly: 0,
      deepDivePly: 0,
      selectedBranchMove: null,
      continuationLine: [],
      branchPlyIndex: 0
    };

    // Clock
    this.clock = new ChessClock('blitz5', 
      (state) => this.renderClockTick(state),
      (timeoutColor) => this.handleClockTimeout(timeoutColor)
    );

    // Deep Dive & Opening Games
    this.deepDiveGame = new Chess();

    // Boards
    this.gameBoard = null;
    this.mainLineBoard = null;
    this.branchBoard = null;

    this.init();
  }

  get moveHistory() { return this.state.moveHistory; }
  set moveHistory(v) { this.state.moveHistory = v; }

  get currentPlyIndex() { return this.state.currentPlyIndex; }
  set currentPlyIndex(v) { this.state.currentPlyIndex = v; }

  get playerColor() { return this.state.playerColor; }
  set playerColor(v) { this.state.playerColor = v; }

  get gameActive() { return this.state.gameActive; }
  set gameActive(v) { this.state.gameActive = v; }

  get isAiThinking() { return this.state.isAiThinking; }
  set isAiThinking(v) { this.state.isAiThinking = v; }

  get isFullscreen() { return this.state.isFullscreen; }
  set isFullscreen(v) { this.state.isFullscreen = v; }

  get playerAccuracyScores() { return this.state.playerAccuracyScores; }
  set playerAccuracyScores(v) { this.state.playerAccuracyScores = v; }

  get moveClassCounts() { return this.state.moveClassCounts; }
  set moveClassCounts(v) { this.state.moveClassCounts = v; }

  get openingIndex() { return this.state.openingIndex; }
  set openingIndex(v) { this.state.openingIndex = v; }

  get openingPly() { return this.state.openingPly; }
  set openingPly(v) { this.state.openingPly = v; }

  get deepDivePly() { return this.state.deepDivePly; }
  set deepDivePly(v) { this.state.deepDivePly = v; }

  get selectedBranchMove() { return this.state.selectedBranchMove; }
  set selectedBranchMove(v) { this.state.selectedBranchMove = v; }

  get continuationLine() { return this.state.continuationLine; }
  set continuationLine(v) { this.state.continuationLine = v; }

  get branchPlyIndex() { return this.state.branchPlyIndex; }
  set branchPlyIndex(v) { this.state.branchPlyIndex = v; }

  init() {
    this.resolvePlayerColor();
    this.engine.setDifficulty(this.settings.difficulty, this.settings.chessElo || 1500);

    // Initialize Coach
    this.coach.mount('coach-container-play');

    // Initialize Main Game Board
    this.gameBoard = new ChessBoardUI('game-board-container', {
      chessGame: this.game,
      orientation: this.playerColor,
      interactive: true,
      onMove: (move) => this.handlePlayerMove(move)
    });

    // Initialize Deep Dive Boards
    this.mainLineBoard = new ChessBoardUI('main-line-board-container', {
      chessGame: this.deepDiveGame,
      orientation: this.playerColor,
      interactive: false
    });

    this.branchBoard = new ChessBoardUI('branch-board-container', {
      chessGame: new Chess(),
      orientation: this.playerColor,
      interactive: false
    });

    // Initialize Opening Explorer Board
    this.openingGame = new Chess();
    this.openingBoard = new ChessBoardUI('opening-board-container', {
      chessGame: this.openingGame,
      orientation: 'white',
      interactive: false,
      onMove: (move) => {
        if (this.openingIndex === -1 && this.freeExploreGame) {
          this.renderOpeningExplorer();
        }
      }
    });

    // Test LLM connection in background
    if (this.llmCoach && this.llmCoach.isReady()) {
      this.testLLMConnection().catch(() => {});
    }

    this.bindEvents();
    this.applyBoardTheme(this.settings.boardTheme || 'wood');
    this.applyUiTheme(this.settings.uiTheme || 'blue');
    this.applyPieceStyle(this.settings.pieceStyle || 'cburnett');
    this.applyCoachIdentity('hikari');
    this.renderSettingsUI();
    this.renderSavedGamesList();
    this.updateMoveTable();
    this.updateMatchMetrics();
    this.updateCapturedPieces();
    this.updateOpeningDisplay();
    this.updateThreatRadar(FactsEngine.analyze(this.game));
    
    // Safely render the eval graph after DOM is ready
    requestAnimationFrame(() => {
      this.renderEvalGraph();
    });
    
    this.initOpeningExplorerUI();

    if (this.playerColor === 'black') {
      setTimeout(() => this.triggerAiMove(), 600);
    } else {
      this.updateBestMoveArrows();
    }
  }

  async testLLMConnection() {
    try {
      if (this.llmCoach && this.llmCoach.isReady()) {
        const result = await this.llmCoach.getDeepExplanation(
          { san: 'e4', classification: 'Good' },
          this.game,
          { materialDelta: 0, hangingPieces: [] }
        );
        if (result && result.text) {
          console.log('✅ LLM Coach connected successfully');
          return true;
        }
      }
      console.warn('⚠️ LLM Coach not responding, using fallback');
      return false;
    } catch (e) {
      console.warn('⚠️ LLM Coach not available:', e.message);
      return false;
    }
  }

  isBookMove(moveSan) {
    const sanHistory = this.moveHistory.map(m => m.san);
    const testHistory = [...sanHistory, moveSan];
    
    for (const opening of OPENINGS_DATABASE) {
      if (testHistory.length <= opening.moves.length) {
        let match = true;
        for (let i = 0; i < testHistory.length; i++) {
          if (opening.moves[i] !== testHistory[i]) {
            match = false;
            break;
          }
        }
        if (match) {
          return {
            isBook: true,
            openingName: opening.name,
            openingId: opening.id,
            keyIdeas: opening.keyIdeas || [],
            nextMove: opening.moves[testHistory.length] || null
          };
        }
      }
    }
    
    return { isBook: false };
  }

  renderClockTick(state) {
    const whiteEl = document.getElementById('clock-white-display');
    const blackEl = document.getElementById('clock-black-display');

    if (whiteEl) {
      whiteEl.textContent = state.whiteFormatted;
      if (state.isWhiteLow) {
        whiteEl.className = 'font-mono text-base font-extrabold px-3 py-0.5 rounded bg-red-950 text-red-400 border border-red-600 animate-pulse';
      } else {
        whiteEl.className = 'font-mono text-base font-extrabold px-3 py-0.5 rounded bg-black/60 text-emerald-400 border border-emerald-500/40';
      }
    }

    if (blackEl) {
      blackEl.textContent = state.blackFormatted;
      if (state.isBlackLow) {
        blackEl.className = 'font-mono text-base font-extrabold px-3 py-0.5 rounded bg-red-950 text-red-400 border border-red-600 animate-pulse';
      } else {
        blackEl.className = 'font-mono text-base font-extrabold px-3 py-0.5 rounded bg-black/60 text-zinc-200 border border-zinc-700';
      }
    }
  }

  handleClockTimeout(timeoutColor) {
    this.gameActive = false;
    this.gameBoard.setInteractive(false);
    const winner = timeoutColor === 'w' ? 'Black' : 'White';
    const loser = timeoutColor === 'w' ? 'White' : 'Black';
    this.updateTurnIndicator(`Time Out! ${winner} wins on time!`);
    this.showGameOverModal(`${winner} Wins!`, 'On Time');
    this.coach.speak(`Time ran out for ${loser}! What a tense speed chess battle!`, 'surprised');
  }

  applyBoardTheme(themeName) {
    this.settings.boardTheme = themeName;
    if (this.gameBoard) this.gameBoard.setBoardTheme(themeName);
    if (this.mainLineBoard) this.mainLineBoard.setBoardTheme(themeName);
    if (this.branchBoard) this.branchBoard.setBoardTheme(themeName);
    if (this.openingBoard) this.openingBoard.setBoardTheme(themeName);
    this.applyBgTheme(this.settings.bgTheme || 'auto');
  }

  applyBgTheme(bgTheme) {
    this.settings.bgTheme = bgTheme || 'auto';

    let color = '#0d0d0f';
    if (this.settings.bgTheme === 'auto') {
      const bgCompliments = {
        wood: '#0d0b09',
        emerald: '#090d0b',
        blue: '#080a0e',
        ic: '#0a0d14',
        purple: '#0a080d',
        slate: '#0e0e0f',
        pink: '#11090d',
        coral: '#120a08'
      };
      color = bgCompliments[this.settings.boardTheme || 'wood'] || '#0d0d0f';
    } else {
      color = this.settings.bgTheme;
    }

    document.body.style.backgroundColor = color;
    document.body.style.transition = 'background-color 0.4s ease';

    const lightBgs = ['#f8f9fa', '#f5f2eb', '#ebefe9', '#e8eff5', '#faf6f0'];
    const isLight = lightBgs.includes(color.toLowerCase());
    if (isLight) {
      document.documentElement.setAttribute('data-theme-type', 'light');
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
    } else {
      document.documentElement.setAttribute('data-theme-type', 'dark');
      document.documentElement.classList.remove('light');
      document.documentElement.classList.add('dark');
    }
  }

  applyPieceStyle(styleName) {
    this.settings.pieceStyle = styleName;
    if (this.gameBoard) this.gameBoard.setPieceStyle(styleName);
    if (this.mainLineBoard) this.mainLineBoard.setPieceStyle(styleName);
    if (this.branchBoard) this.branchBoard.setPieceStyle(styleName);
    if (this.openingBoard) this.openingBoard.setPieceStyle(styleName);
  }

  applyCoachIdentity(identityKey) {
    this.settings.coachIdentity = identityKey;
    if (this.coach) this.coach.setCoachIdentity(identityKey);
  }

  applyUiTheme(uiTheme) {
    this.settings.uiTheme = uiTheme;
    document.body.setAttribute('data-ui-theme', uiTheme);
  }

  renderSettingsUI() {
    const selectColor = document.getElementById('setting-color');
    const selectDiff = document.getElementById('setting-difficulty');
    const selectBoardTheme = document.getElementById('setting-board-theme');
    const selectBgTheme = document.getElementById('setting-bg-theme');
    const selectUiTheme = document.getElementById('setting-ui-theme');
    const selectCoach = document.getElementById('setting-coach-identity');
    const selectPieceStyle = document.getElementById('setting-piece-style');
    const checkArrows = document.getElementById('setting-arrows');
    const inputChessElo = document.getElementById('setting-chess-elo');
    const selectCoachMode = document.getElementById('setting-coach-mode');
    const apiKeyContainer = document.getElementById('api-key-container');

    if (selectColor) selectColor.value = this.settings.playerColor || 'white';
    if (selectDiff) selectDiff.value = this.settings.difficulty || 'ELO';
    if (selectBoardTheme) selectBoardTheme.value = this.settings.boardTheme || 'wood';
    if (selectBgTheme) selectBgTheme.value = this.settings.bgTheme || 'auto';
    if (selectUiTheme) selectUiTheme.value = this.settings.uiTheme || 'blue';
    if (selectCoach) selectCoach.value = this.settings.coachIdentity || 'vivienne';
    if (selectPieceStyle) selectPieceStyle.value = this.settings.pieceStyle || 'cburnett';
    if (checkArrows) checkArrows.checked = this.settings.showArrows !== false;

    if (selectCoachMode) {
      selectCoachMode.value = this.settings.coachMode || 'heuristic';
      if (apiKeyContainer) {
        if (selectCoachMode.value === 'gemini') {
          apiKeyContainer.classList.remove('hidden');
        } else {
          apiKeyContainer.classList.add('hidden');
        }
      }
    }

    if (inputChessElo) {
      const eloVal = this.settings.chessElo || 1500;
      inputChessElo.value = eloVal;
      const matched = Math.ceil((eloVal + 50) / 50) * 50;
      const badge = document.getElementById('engine-elo-match-badge');
      if (badge) {
        badge.textContent = `Engine: ${matched} ELO`;
      }
    }
  }

  resolvePlayerColor() {
    if (this.settings.playerColor === 'random') {
      this.playerColor = Math.random() < 0.5 ? 'white' : 'black';
    } else {
      this.playerColor = this.settings.playerColor || 'white';
    }
  }

  bindToyControls() {
    const btnConnect = document.getElementById('toy-connect');
    if (!btnConnect) return;
    const status = document.getElementById('toy-status');
    const enable = document.getElementById('toy-enabled');
    const slider = document.getElementById('toy-max');
    const sliderLabel = document.getElementById('toy-max-label');
    const btnTest = document.getElementById('toy-test');
    const btnStop = document.getElementById('toy-stop');
    const note = document.getElementById('toy-unsupported');

    if (!ToyController.supported) {
      note?.classList.remove('hidden');
      btnConnect.disabled = true;
      btnConnect.classList.add('opacity-40');
    }

    enable.checked = this.toy.enabled;
    slider.value = this.toy.maxLevel;
    sliderLabel.textContent = this.toy.maxLevel + ' / 20';

    this.toy.onStatus((text, connected) => {
      status.textContent = text;
      btnConnect.textContent = connected ? 'Disconnect' : 'Connect toy';
    });

    btnConnect.addEventListener('click', async () => {
      status.textContent = 'Opening Bluetooth…';
      try {
        if (this.toy.connected) this.toy.disconnect();
        else await this.toy.connect();
      } catch (err) {
        console.error('Toy connect failed:', err);
        const msg = err.message || String(err);
        if (/cancel|chosen|no device selected/i.test(msg)) status.textContent = 'No toy selected';
        else status.textContent = 'Could not connect: ' + msg;
      }
    });
    enable.addEventListener('change', (e) => this.toy.setEnabled(e.target.checked));
    slider.addEventListener('input', (e) => {
      this.toy.setMaxLevel(Number(e.target.value));
      sliderLabel.textContent = this.toy.maxLevel + ' / 20';
    });
    btnTest.addEventListener('click', () => this.toy.vibrate(6, 1000));
    btnStop.addEventListener('click', () => this.toy.stop());

    // Never leave a toy running if the tab is hidden or closed.
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.toy.stop(); });
    window.addEventListener('beforeunload', () => this.toy.stop());
  }

  bindEvents() {
    this.bindToyControls();
    const tabs = document.querySelectorAll('.nav-tab');
    tabs.forEach(tab => {
      tab.addEventListener('click', (e) => {
        const targetTab = tab.dataset.tab;
        this.switchTab(targetTab);
      });
    });

    document.getElementById('btn-first')?.addEventListener('click', () => this.scrubGameToPly(0));
    document.getElementById('btn-back')?.addEventListener('click', () => this.scrubGameToPly(this.currentPlyIndex - 1));
    document.getElementById('btn-next')?.addEventListener('click', () => this.scrubGameToPly(this.currentPlyIndex + 1));
    document.getElementById('btn-current')?.addEventListener('click', () => this.scrubGameToPly(this.moveHistory.length));

    document.getElementById('btn-undo')?.addEventListener('click', () => this.handleUndo());
    document.getElementById('btn-resign')?.addEventListener('click', () => this.handleResign());
    document.getElementById('btn-new-game')?.addEventListener('click', () => this.resetGame());
    document.getElementById('btn-sandbox')?.addEventListener('click', () => this.toggleSandboxMode());
    document.getElementById('btn-expand')?.addEventListener('click', () => this.toggleFullscreen());

    document.getElementById('dd-btn-first')?.addEventListener('click', () => this.scrubDeepDiveToPly(0));
    document.getElementById('dd-btn-back')?.addEventListener('click', () => this.scrubDeepDiveToPly(this.deepDivePly - 1));
    document.getElementById('dd-btn-next')?.addEventListener('click', () => this.scrubDeepDiveToPly(this.deepDivePly + 1));
    document.getElementById('dd-btn-current')?.addEventListener('click', () => this.scrubDeepDiveToPly(this.moveHistory.length));

    document.getElementById('branch-btn-prev')?.addEventListener('click', () => this.scrubBranchPly(this.branchPlyIndex - 1));
    document.getElementById('branch-btn-next')?.addEventListener('click', () => this.scrubBranchPly(this.branchPlyIndex + 1));

    document.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

      if (this.currentTab === 'deepdive') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          this.scrubDeepDiveToPly(this.deepDivePly - 1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          this.scrubDeepDiveToPly(this.deepDivePly + 1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          this.scrubBranchPly(this.branchPlyIndex - 1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          this.scrubBranchPly(this.branchPlyIndex + 1);
        }
      }
    });

    document.getElementById('time-control-select')?.addEventListener('change', (e) => {
      this.clock.setTimeControl(e.target.value);
    });

    document.querySelectorAll('.opening-subtab-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const targetTab = e.currentTarget.dataset.subtab;
        
        document.querySelectorAll('.opening-subtab-btn').forEach(b => {
          if (b.dataset.subtab === targetTab) {
            b.className = 'opening-subtab-btn px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer bg-blue-600 text-white shadow';
          } else {
            b.className = 'opening-subtab-btn px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer bg-[#0d0d0f] text-zinc-400 hover:text-white border border-[#2a2a2e]';
          }
        });

        document.querySelectorAll('.opening-subtab-panel').forEach(panel => {
          if (panel.id === `opening-subtab-panel-${targetTab}`) {
            panel.classList.remove('hidden');
            panel.classList.add('flex');
          } else {
            panel.classList.add('hidden');
            panel.classList.remove('flex');
          }
        });
      });
    });

    document.getElementById('opening-side-filter')?.addEventListener('change', () => {
      this.renderOpeningDropdown();
      this.renderOpeningExplorer();
    });

    document.getElementById('opening-stepper-chips')?.addEventListener('click', (e) => {
      const chip = e.target.closest('.opening-chip');
      if (chip && chip.dataset.ply !== undefined) {
        const ply = parseInt(chip.dataset.ply, 10);
        this.openingPly = ply;
        this.renderOpeningExplorer();
      }
    });

    document.getElementById('opening-select-dropdown')?.addEventListener('change', (e) => {
      const selectedId = e.target.value;
      const index = OPENINGS_DATABASE.findIndex(o => o.id === selectedId);
      if (index !== -1) {
        this.openingIndex = index;
        this.openingPly = 0;
        this.userFlippedOpeningBoard = false;
        this.renderOpeningExplorer();
      }
    });

    document.getElementById('opening-btn-flip')?.addEventListener('click', () => {
      if (this.openingBoard) {
        this.userFlippedOpeningBoard = true;
        const current = this.openingBoard.orientation || 'white';
        const newOrient = current === 'white' ? 'black' : 'white';
        this.openingBoard.setOrientation(newOrient);
      }
    });

    document.getElementById('opening-btn-first')?.addEventListener('click', () => {
      this.openingPly = 0;
      this.renderOpeningExplorer();
    });

    document.getElementById('opening-btn-prev')?.addEventListener('click', () => {
      this.openingPly = Math.max(0, this.openingPly - 1);
      this.renderOpeningExplorer();
    });

    document.getElementById('opening-btn-next')?.addEventListener('click', () => {
      const op = OPENINGS_DATABASE[this.openingIndex] || OPENINGS_DATABASE[0];
      this.openingPly = Math.min(op.moves.length, this.openingPly + 1);
      this.renderOpeningExplorer();
    });

    document.getElementById('opening-btn-last')?.addEventListener('click', () => {
      const op = OPENINGS_DATABASE[this.openingIndex] || OPENINGS_DATABASE[0];
      this.openingPly = op.moves.length;
      this.renderOpeningExplorer();
    });

    document.getElementById('opening-btn-mastered')?.addEventListener('click', () => {
      const op = OPENINGS_DATABASE[this.openingIndex] || OPENINGS_DATABASE[0];
      let mastered = JSON.parse(localStorage.getItem('hikari_mastered_openings') || '[]');
      if (mastered.includes(op.id)) {
        mastered = mastered.filter(id => id !== op.id);
        this.coach.speak(`Removed ${op.name} from your mastered list.`, 'normal');
      } else {
        mastered.push(op.id);
        this.coach.speak(`🎉 Awesome! ${op.name} added to your Mastered Repertoire!`, 'happy');
      }
      localStorage.setItem('hikari_mastered_openings', JSON.stringify(mastered));
      this.renderOpeningExplorer();
      this.renderOpeningDropdown();
    });

    document.getElementById('opening-btn-practice-bot')?.addEventListener('click', () => {
      const op = OPENINGS_DATABASE[this.openingIndex] || OPENINGS_DATABASE[0];
      if (this.openingGame) {
        const fen = this.openingGame.fen();
        this.game = new Chess(fen);
        this.gameBoard.setChessGame(this.game);
        this.gameBoard.setOrientation(op.side === 'black' ? 'black' : 'white');
        this.moveHistory = [];
        this.gameActive = true;
        this.switchTab('play');
        this.coach.speak(`⚔️ Practice position loaded for ${op.name}! Make your move against Coach Naomi!`, 'flirty');
      }
    });

    document.getElementById('btn-generate-review')?.addEventListener('click', () => {
      this.renderEvalGraph();
      this.coach.speak('Game Review updated! Check out your centipawn evaluation graph and move accuracy counts!', 'happy');
    });

    document.getElementById('setting-color')?.addEventListener('change', (e) => {
      this.settings.playerColor = e.target.value;
      Storage.saveSettings(this.settings);
    });

    document.getElementById('setting-chess-elo')?.addEventListener('input', (e) => {
      const eloVal = parseInt(e.target.value, 10) || 1500;
      this.settings.chessElo = eloVal;
      
      const matched = Math.ceil((eloVal + 50) / 50) * 50;
      const badge = document.getElementById('engine-elo-match-badge');
      if (badge) {
        badge.textContent = `Engine: ${matched} ELO`;
      }
      this.engine.setDifficulty('ELO', eloVal);
      Storage.saveSettings(this.settings);
    });

    document.getElementById('setting-arrows')?.addEventListener('change', (e) => {
      this.settings.showArrows = e.target.checked;
      Storage.saveSettings(this.settings);
      if (this.settings.showArrows) {
        this.updateBestMoveArrows();
      } else {
        this.gameBoard.clearArrows();
      }
    });

    document.getElementById('setting-board-theme')?.addEventListener('change', (e) => {
      this.applyBoardTheme(e.target.value);
      Storage.saveSettings(this.settings);
    });

    document.getElementById('setting-bg-theme')?.addEventListener('change', (e) => {
      this.applyBgTheme(e.target.value);
      Storage.saveSettings(this.settings);
    });

    document.getElementById('setting-ui-theme')?.addEventListener('change', (e) => {
      this.applyUiTheme(e.target.value);
      Storage.saveSettings(this.settings);
    });

    document.getElementById('setting-coach-identity')?.addEventListener('change', (e) => {
      this.applyCoachIdentity(e.target.value);
      Storage.saveSettings(this.settings);
    });

    document.getElementById('setting-coach-mode')?.addEventListener('change', (e) => {
      this.settings.coachMode = e.target.value;
      Storage.saveSettings(this.settings);
      this.renderSettingsUI();
      
      if (this.settings.coachMode === 'heuristic') {
        this.coach.speak('Switching to local, 100% free heuristic coach! Zero API cost, instant chess analysis.', 'happy');
      } else {
        this.coach.speak('Switching to Gemini Cloud API mode. Remember to configure your API key below.', 'witty');
      }
    });

    document.getElementById('setting-piece-style')?.addEventListener('change', (e) => {
      this.applyPieceStyle(e.target.value);
      Storage.saveSettings(this.settings);
    });

    document.getElementById('setting-difficulty')?.addEventListener('change', (e) => {
      this.settings.difficulty = e.target.value;
      this.engine.setDifficulty(this.settings.difficulty, this.settings.chessElo || 1500);
      Storage.saveSettings(this.settings);
      this.coach.speak(`AI Grandmaster difficulty changed to ${this.settings.difficulty}! Let's see if you can keep up!`, 'flirty');
    });

    document.getElementById('btn-save-game')?.addEventListener('click', () => this.handleSaveGame());

    // PGN import
    document.getElementById('btn-import-pgn')?.addEventListener('click', () => this.importPgn());
    document.getElementById('btn-clear-pgn')?.addEventListener('click', () => {
      const ta = document.getElementById('pgn-import-textarea');
      const st = document.getElementById('pgn-import-status');
      if (ta) ta.value = '';
      if (st) st.textContent = '';
    });

    // Mistake puzzle bank
    document.getElementById('btn-start-puzzle')?.addEventListener('click', () => this.startDuePuzzle());
    document.getElementById('btn-clear-puzzles')?.addEventListener('click', async () => {
      const { PuzzleBank } = await import('./puzzleBank.js');
      PuzzleBank.clear();
      this.refreshPuzzleDueBadge();
      this.coach.speak('Puzzle bank cleared.', 'normal', null, true);
    });
    this.refreshPuzzleDueBadge();

    // Opening trap trainer
    this.initTrapTrainerUI();
    document.getElementById('btn-start-trap')?.addEventListener('click', () => {
      const sel = document.getElementById('trap-select');
      if (sel?.value) this.startTrapDrill(sel.value);
    });
    document.getElementById('btn-random-trap')?.addEventListener('click', async () => {
      const { OPENING_TRAPS } = await import('./traps.js');
      const t = OPENING_TRAPS[Math.floor(Math.random() * OPENING_TRAPS.length)];
      const sel = document.getElementById('trap-select');
      if (sel) sel.value = t.id;
      this.updateTrapPreview();
      this.startTrapDrill(t.id);
    });
    document.getElementById('trap-select')?.addEventListener('change', () => this.updateTrapPreview());

    // Deep Dive mobile collapsible panels
    document.querySelectorAll('.dd-mobile-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        if (window.matchMedia('(min-width: 1024px)').matches) return;
        const panelId = btn.dataset.ddPanel;
        const panel = panelId ? document.getElementById(panelId) : null;
        if (!panel) return;
        const collapsed = panel.classList.toggle('dd-collapsed');
        btn.classList.toggle('dd-open', !collapsed);
      });
    });
    // Start with branch/coach/tree expanded on first open; user can collapse

    // API Key Settings
    document.getElementById('btn-save-api-key')?.addEventListener('click', () => {
      const input = document.getElementById('setting-gemini-key');
      const status = document.getElementById('api-key-status');
      const key = input?.value?.trim();
      
      if (key && key.length > 10) {
        this.llmCoach.setApiKey('gemini', key);
        if (status) {
          status.textContent = '✅ Status: Gemini API configured and ready!';
          status.className = 'text-[10px] text-emerald-400';
        }
        input.value = '';
        this.coach.speak('Gemini API key saved! I can now provide deep, real-time Grandmaster explanations! 🎉', 'happy');
      } else {
        if (status) {
          status.textContent = '⚠️ Please enter a valid API key';
          status.className = 'text-[10px] text-amber-400';
        }
      }
    });

    document.getElementById('btn-clear-api-key')?.addEventListener('click', () => {
      const status = document.getElementById('api-key-status');
      this.llmCoach.clearApiKey();
      if (status) {
        status.textContent = 'ℹ️ Status: API key cleared (using heuristic coach)';
        status.className = 'text-[10px] text-zinc-400';
      }
      this.coach.speak('API key cleared. I\'ll use my heuristic coach mode for explanations.', 'supportive');
    });

    const statusEl = document.getElementById('api-key-status');
    if (statusEl) {
      fetch('/api/gemini/status')
        .then(res => res.json())
        .then(data => {
          if (data.configured) {
            statusEl.textContent = '✅ Status: Server-side Gemini active automatically!';
            statusEl.className = 'text-[10px] text-emerald-400';
          } else if (this.llmCoach && this.llmCoach.apiKey) {
            statusEl.textContent = '✅ Status: Custom Gemini API key active!';
            statusEl.className = 'text-[10px] text-emerald-400';
          } else {
            statusEl.textContent = 'ℹ️ Status: Using automatic heuristic coach';
            statusEl.className = 'text-[10px] text-zinc-400';
          }
        })
        .catch(() => {
          if (this.llmCoach && this.llmCoach.apiKey) {
            statusEl.textContent = '✅ Status: Custom Gemini API key active!';
            statusEl.className = 'text-[10px] text-emerald-400';
          } else {
            statusEl.textContent = 'ℹ️ Status: Using automatic heuristic coach';
            statusEl.className = 'text-[10px] text-zinc-400';
          }
        });
    }
  }

  switchTab(tabId) {
    document.querySelectorAll('.nav-tab').forEach(t => {
      if (t.dataset.tab === tabId) {
        t.className = 'nav-tab px-4 py-2 rounded-lg bg-[#252529] theme-accent-text font-bold border border-[#3a3a3e] cursor-pointer transition-all shadow-sm flex items-center gap-1.5 text-xs sm:text-sm whitespace-nowrap';
      } else {
        t.className = 'nav-tab px-4 py-2 rounded-lg hover:bg-[#1f1f23] text-zinc-400 hover:text-zinc-200 font-medium cursor-pointer transition-colors flex items-center gap-1.5 text-xs sm:text-sm whitespace-nowrap';
      }
    });

    document.querySelectorAll('.tab-content').forEach(content => {
      content.classList.remove('active');
    });

    const activeContent = document.getElementById(`tab-${tabId}`);
    if (activeContent) {
      activeContent.classList.add('active');
    }

    if (tabId === 'deepdive' || tabId === 'review') {
      const activeContent = document.getElementById('tab-deepdive');
      if (activeContent) activeContent.classList.add('active');
      this.initDeepDive();
      this.coach.reactToDeepDive();
    } else if (tabId === 'review') {
      this.renderEvalGraph();
      this.coach.speak('Here is your full game review and advantage graph! 📊', 'happy');
    } else if (tabId === 'openings') {
      this.updateOpeningDisplay();
      this.coach.speak('Opening Book Explorer active! Browse grandmaster lines and win statistics! 📖', 'flirty');
    }
  }

  async handlePlayerMove(move) {
    // Lesson / daily puzzle: intercept before normal game logic
    if (this.lessonPracticeMode && typeof this._lessonPracticeHandler === 'function') {
      try {
        // Board may have already applied the move via chessground+chess.js — ensure SAN exists
        await this._lessonPracticeHandler(move);
      } catch (e) {
        console.warn('Lesson practice handler error:', e);
      }
      return;
    }

    if (this.sandboxMode) {
      this.game.undo();
      const playedMove = this.game.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
      if (!playedMove) {
        this.gameBoard.updateBoard();
        return;
      }
      this.gameBoard.renderBoard();
      
      this.sandboxMoves.push(playedMove.san);
      
      const movesLine = document.getElementById('sandbox-moves-line');
      if (movesLine) {
        movesLine.textContent = `Moves: ${this.sandboxMoves.join(' ')}`;
      }
      
      const evalText = document.getElementById('sandbox-eval-text');
      if (evalText) evalText.textContent = 'Evaluating...';
      
      try {
        const result = await this.engine.analyzePosition(this.game.fen(), 3);
        if (result && result.length > 0 && evalText) {
          const topScore = result[0].score;
          const scoreStr = (topScore / 100).toFixed(1);
          evalText.textContent = topScore > 0 ? `+${scoreStr}` : scoreStr;
        }
      } catch (e) {
        console.error('Error analyzing sandbox position:', e);
      }
      
      const facts = FactsEngine.analyze(this.game);
      this.updateThreatRadar(facts);
      return;
    }

    if (!this.gameActive) return;

    if (this.refutationMode) {
      const uci = move.from + move.to + (move.promotion || '');
      this.game.undo();
      const fenBefore = this.game.fen();
      const playedMove = this.game.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });

      if (!playedMove) {
        this.gameBoard.updateBoard();
        return;
      }

      this.gameBoard.renderBoard();
      this.updateTurnIndicator('Evaluating...');

      try {
        const candidates = await this.engine.analyzePosition(fenBefore, 3);
        if (candidates && candidates.length > 0) {
          const bestUci = candidates[0].moveUci;
          const topScore = candidates[0].score;
          const playedCand = candidates.find(c => c.moveUci === uci || c.moveUci === uci.slice(0, 4));
          let playedScore;
          if (playedCand) {
            playedScore = playedCand.score;
          } else {
            const afterCands = await this.engine.analyzePosition(this.game.fen(), 1);
            playedScore = (afterCands && afterCands.length > 0) ? -(afterCands[0].score || 0) : (topScore - 40);
          }
          const diff = Math.max(0, topScore - playedScore);

          const facts = FactsEngine.analyze(this.game);
          this.updateThreatRadar(facts);

          if (diff < 50) {
            this.coach.speak(`Excellent defense with ${playedMove.san}!`, 'happy', {
              rationale: `You found a very precise defensive reply to hold the position! Perfect calculation.`,
              enemyPlan: `Opponent's initial refutation threat has been neutralized or mitigated.`,
              warning: `Keep staying solid.`
            }, true);
          } else {
            this.coach.speak(`Ah, ${playedMove.san} is still under pressure.`, 'concern', {
              rationale: `The best defense was to play **${candidates[0].san || bestUci}**, which would keep the position more tenable.`,
              enemyPlan: `Opponent continues to have a strong attack.`,
              warning: `Study the refutation line to see where the defense cracked.`
            }, true);
          }
        }
      } catch (e) {
        console.error('Refutation defense evaluation error:', e);
      }

      if (!this.game.isGameOver()) {
        setTimeout(() => this.triggerRefutationAiMove(), 1500);
      }
      return;
    }

    if (!this.clock.isRunning) {
      this.clock.startTimer('w');
    }
    this.clock.switchTurn();

    const uci = move.from + move.to + (move.promotion || '');
    
    this.game.undo();
    const fenBefore = this.game.fen();
    this.game.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });

    let classification = 'Good';
    let bestMoveSan = '';
    let bestUciStored = '';
    let playedScore = 0;
    let scoreFromWhite = 0;

    const bookCheck = this.isBookMove(move.san);
    let isBookMove = false;
    let matchedOpeningName = '';

    if (bookCheck.isBook) {
      isBookMove = true;
      matchedOpeningName = bookCheck.openingName;
    }

    try {
      const candidates = await this.engine.analyzePosition(fenBefore, 3);
      if (candidates && candidates.length > 0) {
        const bestUci = candidates[0].moveUci;
        bestUciStored = bestUci || '';
        bestMoveSan = candidates[0].san || candidates[0].moveUci;
        const topScore = candidates[0].score;

        const playedCand = candidates.find(c => c.moveUci === uci || c.moveUci === uci.slice(0, 4));
        if (playedCand) {
          playedScore = playedCand.score;
        } else {
          const fenAfter = this.game.fen();
          const afterCands = await this.engine.analyzePosition(fenAfter, 1);
          if (afterCands && afterCands.length > 0) {
            playedScore = -(afterCands[0].score || 0);
          } else {
            playedScore = topScore - 40;
          }
        }

        scoreFromWhite = move.color === 'w' ? playedScore : -playedScore;
        const diff = Math.max(0, topScore - playedScore);

        const playerElo = this.settings.chessElo ||
          (this.settings.difficulty === 'Beginner' ? 1000 :
           this.settings.difficulty === 'Master' ? 2200 : 1500);

        const result = MoveClassifier.classifyMove({
          playedUci: uci,
          bestUci: bestUci,
          evalBefore: topScore,
          evalAfter: playedScore,
          isSacrifice: isMaterialSacrifice(move),
          isBook: isBookMove,
          openingName: matchedOpeningName,
          playerElo
        });

        classification = result.classification;
        const moveAcc = Math.max(15, Math.round(100 * Math.exp(-0.003 * diff)));
        this.playerAccuracyScores.push(moveAcc);
      }
    } catch (err) {
      console.error('Error classifying player move:', err);
    }

    if (isBookMove) {
      classification = 'Book';
    }

    const facts = FactsEngine.analyze(this.game);

    this.moveHistory.push({
      fen: this.game.fen(),
      fenBefore,
      san: move.san,
      uci: uci,
      from: move.from,
      to: move.to,
      promotion: move.promotion || undefined,
      color: move.color,
      classification: classification,
      bestMoveSan: bestMoveSan,
      bestUci: bestUciStored,
      score: playedScore,
      scoreFromWhite: scoreFromWhite,
      isBook: isBookMove,
      openingName: matchedOpeningName,
      facts: facts
    });

    // Reward the player's move on the connected toy (does nothing if not connected)
    this.toy.rewardForMove(classification);

    this.currentPlyIndex = this.moveHistory.length;
    this.updateMoveTable();
    this.updateMatchMetrics();
    this.updateCapturedPieces();
    this.updateTimelineProgress();
    this.updateOpeningDisplay();
    this.gameBoard.clearArrows();

    if (this.checkGameOver()) {
      this.clock.stopTimer();
      return;
    }

    const moveResult = {
      san: move.san,
      piece: move.piece,
      isCheck: this.game.inCheck(),
      isCheckmate: this.game.isCheckmate(),
      isCapture: move.captured !== undefined,
      isPlayer: true,
      classification: classification,
      bestMoveSan: bestMoveSan,
      openingName: matchedOpeningName,
      isBook: isBookMove,
      game: this.game,
      facts: facts
    };

    await this.coach.reactToMove(moveResult);
    this.updateThreatRadar(facts);

    const isAiTurn = (this.playerColor === 'white' && this.game.turn() === 'b') ||
                     (this.playerColor === 'black' && this.game.turn() === 'w');

    const needsLesson = !isBookMove && ['Mistake', 'Blunder', 'Inaccuracy'].includes(classification);

    const resumeAi = () => {
      if (isAiTurn && this.gameActive && !this.lessonPracticeMode) {
        setTimeout(() => this.triggerAiMove(), 600);
      } else if (this.settings.showArrows) {
        this.updateBestMoveArrows();
      }
    };

    if (needsLesson && bestMoveSan) {
      const { showLessonCard, derivePrinciple } = await import('./lessonCard.js');
      const { PuzzleBank } = await import('./puzzleBank.js');
      // Auto-bank blunders for spaced repetition
      if (classification === 'Blunder' && bestUciStored) {
        PuzzleBank.add({
          fen: fenBefore,
          bestUci: bestUciStored,
          bestMoveSan,
          playedSan: move.san,
          classification,
          principle: derivePrinciple({ classification, san: move.san, bestMoveSan, facts }),
          orientation: this.playerColor
        });
        this.refreshPuzzleDueBadge();
      }
      showLessonCard({
        fenBefore,
        playedSan: move.san,
        bestMoveSan,
        bestUci: bestUciStored,
        classification,
        facts,
        orientation: this.playerColor,
        onContinue: resumeAi,
        onPractice: (p) => this.startLessonPractice(p),
        onSavePuzzle: (p) => {
          PuzzleBank.add(p);
          this.refreshPuzzleDueBadge();
        }
      });
      // AI waits until student continues or finishes practice
    } else {
      if (isAiTurn) {
        setTimeout(() => this.triggerAiMove(), 1800);
      } else if (this.settings.showArrows) {
        this.updateBestMoveArrows();
      }
    }
  }

  async triggerAiMove() {
    if (!this.gameActive || this.isAiThinking) return;

    if (!this.clock.isRunning) {
      this.clock.startTimer('w');
    }

    this.isAiThinking = true;
    this.gameBoard.setInteractive(false);
    this.updateTurnIndicator('Thinking...');

    try {
      const result = await this.engine.getBestMove(this.game.fen(), this.settings.difficulty, this.settings.chessElo || 1500);
      // Strength limiting is handled entirely by Stockfish UCI_LimitStrength / UCI_Elo / Skill Level.
      // Random-move lottery removed — it produced non-human positions with zero teaching value.
      let bestMoveUci = result.bestMove;

      if (bestMoveUci && this.gameActive) {
        const from = bestMoveUci.substring(0, 2);
        const to = bestMoveUci.substring(2, 4);
        const promotion = bestMoveUci.length > 4 ? bestMoveUci.substring(4, 5) : undefined;

        const moveRes = this.game.move({ from, to, promotion });
        if (moveRes) {
          let aiClassification = 'Good';
          let aiScore = 0;
          let bestAiMoveSan = '';
          
          if (result.multiPV && result.multiPV.length > 0) {
            const bestAiMove = result.multiPV[0];
            bestAiMoveSan = bestAiMove.san || bestAiMove.moveUci;
            const playedAiMove = result.multiPV.find(m => m.moveUci === bestMoveUci);
            
            // Prefer real MultiPV score; if missing, use top score (move was engine choice) rather than inventing -150
            aiScore = playedAiMove ? playedAiMove.score : bestAiMove.score;
            const topScore = bestAiMove.score;

            const classRes = MoveClassifier.classifyMove({
              playedUci: bestMoveUci,
              bestUci: bestAiMove.moveUci,
              evalBefore: topScore,
              evalAfter: aiScore,
              isSacrifice: isMaterialSacrifice(moveRes)
            });

            aiClassification = classRes.classification;
            console.log(`🤖 AI Move: ${moveRes.san} | Score: ${aiScore} | Class: ${aiClassification}`);
          }
          
          const scoreFromWhite = moveRes.color === 'w' ? aiScore : -aiScore;
          const facts = FactsEngine.analyze(this.game);

          this.moveHistory.push({
            fen: this.game.fen(),
            san: moveRes.san,
            uci: bestMoveUci,
            from: from,
            to: to,
            promotion: promotion || undefined,
            color: moveRes.color,
            score: aiScore,
            scoreFromWhite: scoreFromWhite,
            classification: aiClassification,
            bestMoveSan: bestAiMoveSan,
            isBook: false,
            facts: facts
          });

          this.currentPlyIndex = this.moveHistory.length;
          this.gameBoard.setLastMove(from, to);
          this.gameBoard.renderBoard();
          this.updateMoveTable();
          this.updateMatchMetrics();
          this.updateCapturedPieces();
          this.updateTimelineProgress();
          this.updateOpeningDisplay();
          this.clock.switchTurn();

          const moveResult = {
            san: moveRes.san,
            piece: moveRes.piece,
            isCheck: this.game.inCheck(),
            isCheckmate: this.game.isCheckmate(),
            isCapture: moveRes.captured !== undefined,
            isPlayer: false,
            classification: aiClassification,
            game: this.game,
            facts: facts
          };

          await this.coach.reactToMove(moveResult);
          this.updateThreatRadar(facts);

          if (this.checkGameOver()) {
            this.clock.stopTimer();
          }
        }
      }
    } catch (e) {
      console.error('Error in AI move execution:', e);
    } finally {
      this.isAiThinking = false;
      this.gameBoard.setInteractive(true);
      this.updateTurnIndicator();

      if (this.settings.showArrows && this.gameActive) {
        this.updateBestMoveArrows();
      }
    }
  }

  async updateBestMoveArrows() {
    if (!this.settings.showArrows || !this.gameActive) return;

    const currentFen = this.game.fen();
    const candidateMoves = await this.engine.analyzePosition(currentFen, 3);
    if (!candidateMoves.length) return;

    const bestScore = candidateMoves[0]?.score ?? 0;
    const arrows = candidateMoves.map((cand) => {
      if (!cand.moveUci) return null;
      const diff = Math.max(0, bestScore - (cand.score ?? 0));
      let brush = 'green';
      let rank = 1;
      if (diff > 80) { brush = 'red'; rank = 4; }
      else if (diff > 35) { brush = 'yellow'; rank = 3; }
      else if (diff > 5) { brush = 'blue'; rank = 2; }

      return {
        from: cand.moveUci.substring(0, 2),
        to: cand.moveUci.substring(2, 4),
        rank: rank,
        brush: brush
      };
    }).filter(Boolean);

    this.gameBoard.setArrows(arrows);
  }

  showGameOverModal(title, subtitle) {
    const existing = document.getElementById('game-over-modal');
    if (existing) existing.remove();

    // Build a simple post-game accuracy report from player moves
    const playerColorChar = this.playerColor === 'white' ? 'w' : 'b';
    const playerMoves = this.moveHistory.filter(m => m.color === playerColorChar);
    const avgAcc = this.playerAccuracyScores.length > 0
      ? Math.round(this.playerAccuracyScores.reduce((a, b) => a + b, 0) / this.playerAccuracyScores.length)
      : null;

    const classCounts = { Brilliant: 0, 'Best Move': 0, Excellent: 0, Good: 0, Book: 0, Inaccuracy: 0, Mistake: 0, Blunder: 0 };
    playerMoves.forEach(m => {
      const c = m.classification || 'Good';
      if (classCounts[c] !== undefined) classCounts[c]++;
      else classCounts.Good++;
    });

    // Rank worst moves by classification severity
    const severity = { Blunder: 4, Mistake: 3, Inaccuracy: 2 };
    const worst = playerMoves
      .filter(m => severity[m.classification])
      .sort((a, b) => (severity[b.classification] || 0) - (severity[a.classification] || 0))
      .slice(0, 3);
    const best = playerMoves
      .filter(m => ['Brilliant', 'Best Move', 'Excellent'].includes(m.classification))
      .slice(0, 3);

    const openingLabel = document.getElementById('live-opening-label')?.textContent || 'Custom game';

    const overlay = document.createElement('div');
    overlay.id = 'game-over-modal';
    overlay.className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm opacity-0 transition-opacity duration-300';

    const modal = document.createElement('div');
    modal.className = 'bg-[#16161a] border border-[#2a2a2e] p-6 rounded-2xl shadow-2xl flex flex-col items-center gap-3 transform scale-95 transition-transform duration-300 max-w-md w-full mx-4 text-center';

    const titleEl = document.createElement('h2');
    titleEl.className = 'text-2xl font-black text-white tracking-wide';
    titleEl.textContent = title;

    const subEl = document.createElement('p');
    subEl.className = 'text-zinc-400 font-medium text-sm';
    subEl.textContent = subtitle;

    const report = document.createElement('div');
    report.className = 'w-full mt-1 text-left space-y-2.5';
    report.innerHTML = `
      <div class="bg-[#0d0d0f] border border-[#2a2a2e] rounded-xl p-3 space-y-2">
        <div class="flex items-center justify-between text-xs">
          <span class="text-zinc-400 font-semibold uppercase tracking-wider">Accuracy</span>
          <span class="font-mono font-bold text-emerald-400 text-sm">${avgAcc !== null ? avgAcc + '%' : '—'}</span>
        </div>
        <div class="flex flex-wrap gap-1.5 text-[10px]">
          ${classCounts.Brilliant ? `<span class="px-1.5 py-0.5 rounded border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">!! ${classCounts.Brilliant}</span>` : ''}
          ${classCounts['Best Move'] ? `<span class="px-1.5 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">★ ${classCounts['Best Move']}</span>` : ''}
          ${classCounts.Excellent ? `<span class="px-1.5 py-0.5 rounded border border-teal-500/30 bg-teal-500/10 text-teal-300">✓ ${classCounts.Excellent}</span>` : ''}
          ${classCounts.Inaccuracy ? `<span class="px-1.5 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-300">?! ${classCounts.Inaccuracy}</span>` : ''}
          ${classCounts.Mistake ? `<span class="px-1.5 py-0.5 rounded border border-orange-500/30 bg-orange-500/10 text-orange-300">? ${classCounts.Mistake}</span>` : ''}
          ${classCounts.Blunder ? `<span class="px-1.5 py-0.5 rounded border border-red-500/30 bg-red-500/10 text-red-300">?? ${classCounts.Blunder}</span>` : ''}
        </div>
        <p class="text-[10px] text-zinc-500 truncate">${openingLabel}</p>
      </div>
      ${worst.length ? `
        <div class="bg-[#0d0d0f] border border-red-500/20 rounded-xl p-3">
          <div class="text-[10px] font-bold text-red-400 uppercase tracking-wider mb-1.5">Review these moves</div>
          <div class="space-y-1">
            ${worst.map(m => {
              const idx = this.moveHistory.indexOf(m) + 1;
              return `<button onclick="window.app.closeGameOverAndReview(${idx})" class="w-full text-left text-xs px-2 py-1.5 rounded bg-red-950/20 hover:bg-red-950/40 border border-red-500/20 text-zinc-200 cursor-pointer flex justify-between">
                <span class="font-mono">${m.san}</span>
                <span class="text-red-400 font-semibold">${m.classification}${m.bestMoveSan ? ' → ' + m.bestMoveSan : ''}</span>
              </button>`;
            }).join('')}
          </div>
        </div>
      ` : ''}
      ${best.length ? `
        <div class="bg-[#0d0d0f] border border-emerald-500/20 rounded-xl p-3">
          <div class="text-[10px] font-bold text-emerald-400 uppercase tracking-wider mb-1.5">Strong moments</div>
          <div class="flex flex-wrap gap-1">
            ${best.map(m => `<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">${m.san}</span>`).join('')}
          </div>
        </div>
      ` : ''}
    `;

    const btnRow = document.createElement('div');
    btnRow.className = 'flex gap-2 mt-2 w-full';

    const reviewBtn = document.createElement('button');
    reviewBtn.className = 'flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg transition-colors text-sm';
    reviewBtn.textContent = 'Review in Deep Dive';
    reviewBtn.onclick = () => {
      overlay.remove();
      const deepTab = document.querySelector('[data-tab="deepdive"]');
      if (deepTab) deepTab.click();
      this.enterDeepDiveFromGame?.();
      this.scrubDeepDiveToPly(this.moveHistory.length);
    };

    const closeBtn = document.createElement('button');
    closeBtn.className = 'px-4 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold rounded-lg transition-colors text-sm';
    closeBtn.textContent = 'Close';
    closeBtn.onclick = () => {
      overlay.classList.remove('opacity-100');
      overlay.classList.add('opacity-0');
      setTimeout(() => overlay.remove(), 300);
    };

    btnRow.appendChild(reviewBtn);
    btnRow.appendChild(closeBtn);

    modal.appendChild(titleEl);
    modal.appendChild(subEl);
    modal.appendChild(report);
    modal.appendChild(btnRow);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    requestAnimationFrame(() => {
      overlay.classList.remove('opacity-0');
      overlay.classList.add('opacity-100');
      modal.classList.remove('scale-95');
      modal.classList.add('scale-100');
    });
  }

  closeGameOverAndReview(plyIndex) {
    const modal = document.getElementById('game-over-modal');
    if (modal) modal.remove();
    const deepTab = document.querySelector('[data-tab="deepdive"]');
    if (deepTab) deepTab.click();
    if (typeof this.enterDeepDiveFromGame === 'function') this.enterDeepDiveFromGame();
    this.scrubDeepDiveToPly(plyIndex);
  }

  checkGameOver() {
    if (this.game.isGameOver()) {
      this.gameActive = false;
      this.gameBoard.setInteractive(false);

      let resultText = 'Game Over';
      let subtitle = 'The game has ended.';
      if (this.game.isCheckmate()) {
        const winner = this.game.turn() === 'w' ? 'Black' : 'White';
        resultText = `${winner} Wins!`;
        subtitle = 'By Checkmate';
      } else if (this.game.isDraw()) {
        resultText = 'Draw';
        subtitle = 'By stalemate or repetition';
      }

      this.updateTurnIndicator(resultText);
      this.showGameOverModal(resultText, subtitle);
      return true;
    }
    this.updateTurnIndicator();
    return false;
  }

  scrubGameToPly(plyIndex) {
    if (plyIndex < 0 || plyIndex > this.moveHistory.length) return;

    this.currentPlyIndex = plyIndex;

    const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    let tempGame;

    if (plyIndex === 0) {
      tempGame = new Chess(START_FEN);
    } else if (this.moveHistory[plyIndex - 1]?.fen) {
      try {
        tempGame = new Chess(this.moveHistory[plyIndex - 1].fen);
      } catch {
        tempGame = null;
      }
    }

    if (!tempGame) {
      tempGame = new Chess();
      for (let i = 0; i < plyIndex; i++) {
        const item = this.moveHistory[i];
        if (item?.from && item?.to) {
          tempGame.move({ from: item.from, to: item.to, promotion: item.promotion || 'q' });
        }
      }
    }

    this.gameBoard.setChessGame(tempGame);

    if (plyIndex > 0) {
      const last = this.moveHistory[plyIndex - 1];
      this.gameBoard.setLastMove(last.from, last.to);
    } else {
      this.gameBoard.setLastMove(null, null);
    }

    const isAtCurrent = plyIndex === this.moveHistory.length;
    this.gameBoard.setInteractive(isAtCurrent && this.gameActive);

    this.highlightMoveTableRow(plyIndex);
    this.updateTimelineProgress();
    this.updateCapturedPieces();

    const facts = FactsEngine.analyze(tempGame);
    this.updateThreatRadar(facts);
  }

  handleUndo() {
    if (this.moveHistory.length === 0) return;

    const isPlayerTurn = (this.playerColor === 'white' && this.game.turn() === 'w') ||
                         (this.playerColor === 'black' && this.game.turn() === 'b');

    const undoCount = isPlayerTurn && this.moveHistory.length >= 2 ? 2 : 1;

    for (let i = 0; i < undoCount; i++) {
      this.game.undo();
      this.moveHistory.pop();
      if (this.playerAccuracyScores.length > 0) this.playerAccuracyScores.pop();
    }

    this.currentPlyIndex = this.moveHistory.length;
    this.gameActive = true;

    if (this.moveHistory.length > 0) {
      const last = this.moveHistory[this.moveHistory.length - 1];
      this.gameBoard.setLastMove(last.from, last.to);
    } else {
      this.gameBoard.setLastMove(null, null);
    }

    this.gameBoard.setChessGame(this.game);
    this.gameBoard.setInteractive(true);
    this.updateMoveTable();
    this.updateMatchMetrics();
    this.updateCapturedPieces();
    this.updateTimelineProgress();
    this.coach.reactToUndo();

    const facts = FactsEngine.analyze(this.game);
    this.updateThreatRadar(facts);

    if (this.settings.showArrows) {
      this.updateBestMoveArrows();
    }
  }

  handleResign() {
    if (!this.gameActive) return;

    this.gameActive = false;
    this.gameBoard.setInteractive(false);
    this.updateTurnIndicator('Resigned');
    const winner = this.playerColor === 'white' ? 'Black' : 'White';
    this.showGameOverModal(`${winner} Wins!`, 'By Resignation');
    this.coach.reactToResign();
  }

  resetGame() {
    this.game = new Chess();
    this.moveHistory = [];
    this.currentPlyIndex = 0;
    this.playerAccuracyScores = [];
    this.gameActive = true;
    this.isAiThinking = false;
    this.clock.reset();

    this.resolvePlayerColor();
    this.gameBoard.setChessGame(this.game);
    this.gameBoard.setOrientation(this.playerColor);
    this.gameBoard.setLastMove(null, null);
    this.gameBoard.clearArrows();
    this.gameBoard.setInteractive(true);

    this.updateMoveTable();
    this.updateMatchMetrics();
    this.updateCapturedPieces();
    this.updateTimelineProgress();
    this.updateTurnIndicator();

    const facts = FactsEngine.analyze(this.game);
    this.updateThreatRadar(facts);

    this.coach.speak(`New game started! You play as ${this.playerColor}. Show me your finest moves! ✨`, 'flirty');

    if (this.playerColor === 'black') {
      setTimeout(() => this.triggerAiMove(), 500);
    } else if (this.settings.showArrows) {
      this.updateBestMoveArrows();
    }
  }

  toggleFullscreen() {
    const wrapper = document.getElementById('game-board-container');
    if (!wrapper) return;

    this.isFullscreen = !this.isFullscreen;

    if (this.isFullscreen) {
      wrapper.classList.add('fixed', 'inset-0', 'z-50', 'bg-slate-950/95', 'p-6', 'flex', 'items-center', 'justify-center');
    } else {
      wrapper.classList.remove('fixed', 'inset-0', 'z-50', 'bg-slate-950/95', 'p-6', 'flex', 'items-center', 'justify-center');
    }
  }

  async initDeepDive() {
    this.deepDivePly = this.moveHistory.length;
    this.scrubDeepDiveToPly(this.deepDivePly);
  }

  async scrubDeepDiveToPly(plyIndex) {
    if (plyIndex === undefined || plyIndex === null || isNaN(plyIndex) || !isFinite(plyIndex)) {
      plyIndex = 0;
    }
    plyIndex = Math.max(0, Math.min(plyIndex, this.moveHistory.length));
    this.deepDivePly = plyIndex;

    // Prefer stored FEN after the target ply (avoids full replay on long games).
    // moveHistory[i].fen is the position AFTER move i.
    const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    let loadedFromFen = false;

    if (plyIndex === 0) {
      this.deepDiveGame = new Chess(START_FEN);
      loadedFromFen = true;
    } else {
      const target = this.moveHistory[plyIndex - 1];
      if (target && target.fen) {
        try {
          this.deepDiveGame = new Chess(target.fen);
          loadedFromFen = true;
        } catch (e) {
          console.warn('Invalid stored FEN, falling back to replay:', e);
        }
      }
    }

    if (!loadedFromFen) {
      this.deepDiveGame = new Chess();
      for (let i = 0; i < plyIndex; i++) {
        const item = this.moveHistory[i];
        if (item && item.from && item.to) {
          try {
            this.deepDiveGame.move({
              from: item.from,
              to: item.to,
              promotion: item.promotion || 'q'
            });
          } catch (e) {
            console.warn('Invalid move in deep dive replay:', item);
          }
        }
      }
    }

    if (this.mainLineBoard) {
      this.mainLineBoard.setChessGame(this.deepDiveGame);
      this.mainLineBoard.setOrientation(this.playerColor);
    }

    if (plyIndex > 0) {
      const last = this.moveHistory[plyIndex - 1];
      if (last && last.from && last.to) {
        this.mainLineBoard.setLastMove(last.from, last.to);
      } else {
        this.mainLineBoard.setLastMove(null, null);
      }
    } else {
      this.mainLineBoard.setLastMove(null, null);
    }

    const counter = document.getElementById('dd-ply-counter');
    if (counter) {
      const total = this.moveHistory.length || 0;
      counter.textContent = `Move ${plyIndex} / ${total}`;
    }

    this.loadBranchCandidates();

    setTimeout(() => {
      this.renderEvalGraph();
    }, 50);

    this.updateDeepDiveCoachReview(plyIndex);
  }

  async updateDeepDiveCoachReview(plyIndex) {
    const container = document.getElementById('dd-coach-breakdown-content');
    const counterEl = document.getElementById('dd-coach-review-counter');
    if (!container) return;

    if (counterEl) {
      counterEl.textContent = `Showing Move ${plyIndex} of ${this.moveHistory.length}`;
    }

    if (this.moveHistory.length === 0) {
      container.innerHTML = `<div class="text-zinc-500 text-xs p-6 text-center">No game moves recorded yet. Play a game or load saved games to review!</div>`;
      return;
    }

    if (plyIndex === 0) {
      container.innerHTML = `
        <div class="bg-[#0d0d0f] p-4 rounded-xl border border-[#2a2a2e] flex flex-col gap-3">
          <div class="flex items-center gap-2">
            <span class="text-base">👑</span>
            <h4 class="font-bold text-white text-xs uppercase tracking-wider">Coach Naomi's Opening Guidance</h4>
          </div>
          <p class="text-xs text-zinc-300 leading-relaxed">
            "Welcome to the starting position! Before any moves are played, remember our core principles: control the central squares (e4, d4, e5, d5), develop your Knights before your Bishops, and prepare to castle early to keep your King secure."
          </p>
        </div>
      `;
      return;
    }

    const moveItem = this.moveHistory[plyIndex - 1];
    const classification = moveItem.classification || 'Good';
    const badge = this.getClassificationBadge(classification);
    const san = moveItem.san;
    const isWhite = moveItem.color === 'w';
    const moveNum = Math.ceil(plyIndex / 2);

    const tempGame = new Chess();
    for (let i = 0; i < plyIndex; i++) {
      tempGame.move(this.moveHistory[i].uci || this.moveHistory[i].san);
    }

    let explanation = {
      text: `Move ${san} played.`,
      rationale: `Executing ${san} develops your pieces and controls critical squares.`,
      enemyPlan: `Opponent will attempt to challenge central control and probe for weak points.`,
      warning: `Keep pieces defended and stay alert for tactical pins.`
    };

    if (this.llmCoach) {
      try {
        explanation = await this.llmCoach.getDeepExplanation({
          san: moveItem.san,
          classification: moveItem.classification,
          isBook: moveItem.isBook,
          openingName: moveItem.openingName,
          bestMoveSan: moveItem.bestMoveSan,
          bestLineSan: moveItem.bestLineSan
        }, tempGame, moveItem.facts);
      } catch (e) {
        console.warn('Error getting deep explanation for review:', e);
      }
    }

    container.innerHTML = `
      <div class="flex flex-col gap-3">
        <div class="bg-[#0d0d0f] p-3 rounded-lg border border-[#2a2a2e] flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="text-xs font-mono font-bold text-blue-400">Move ${moveNum} (${isWhite ? 'White' : 'Black'})</span>
            <span class="text-sm font-bold text-white font-mono px-2 py-0.5 bg-[#16161a] rounded border border-[#2a2a2e]">${san}</span>
          </div>
          <div class="flex items-center gap-2">
            <div>${badge}</div>
            <span class="text-[11px] font-mono text-zinc-400">${moveItem.scoreFromWhite !== undefined ? (moveItem.scoreFromWhite > 0 ? `+${moveItem.scoreFromWhite.toFixed(1)}` : moveItem.scoreFromWhite.toFixed(1)) : '0.0'}</span>
          </div>
        </div>

        <div class="bg-[#0d0d0f] p-3 rounded-lg border border-[#2a2a2e] flex flex-col gap-2.5">
          <div class="flex items-center gap-1.5 border-b border-[#2a2a2e] pb-2">
            <span class="text-sm">👑</span>
            <h4 class="font-bold text-white text-[11px] uppercase tracking-wider">Coach Naomi's Grandmaster Analysis</h4>
          </div>
          
          <div class="flex flex-col gap-2.5 text-xs text-zinc-300 leading-relaxed">
            <div class="p-2.5 bg-blue-950/30 rounded border border-blue-900/40">
              <span class="font-bold text-blue-400 block mb-1.5 flex items-center gap-1">
                <span>📘</span> Strategic Rationale & Aim:
              </span>
              <p class="text-zinc-200 font-medium">${explanation.text || ''}</p>
              ${explanation.beginnerInsight ? `
                <div class="mt-2 pt-2 border-t border-blue-900/20">
                  <span class="text-[10px] font-bold text-emerald-400 uppercase tracking-wider block mb-0.5">🐣 Beginner's Lens:</span>
                  <p class="text-zinc-400">${explanation.beginnerInsight}</p>
                </div>
              ` : ''}
              ${explanation.advancedInsight ? `
                <div class="mt-2 pt-2 border-t border-blue-900/20">
                  <span class="text-[10px] font-bold text-cyan-400 uppercase tracking-wider block mb-0.5">🧠 Grandmaster's Lens:</span>
                  <p class="text-zinc-400">${explanation.advancedInsight}</p>
                </div>
              ` : ''}
              ${explanation.rationale && explanation.rationale !== explanation.text ? `
                <p class="text-zinc-400 mt-2">${explanation.rationale}</p>
              ` : ''}
            </div>
            <div class="p-2.5 bg-purple-950/30 rounded border border-purple-900/40">
              <span class="font-bold text-purple-400 block mb-1">⚔️ Opponent Intention & Threats:</span>
              ${explanation.enemyPlan || 'No immediate opponent threats or plans detected.'}
            </div>
            <div class="p-2.5 bg-amber-950/30 rounded border border-amber-900/40">
              <span class="font-bold text-amber-400 block mb-1">⚠️ What to watch out for:</span>
              ${explanation.warning || 'No critical hazards detected. Maintain active pieces.'}
            </div>
          </div>

          ${(['Mistake', 'Blunder', 'Inaccuracy'].includes(classification) && moveItem.bestMoveSan)
            ? `<button
                id="dd-show-refutation-btn"
                onclick="window.app.showWhyMoveFails(${plyIndex})"
                class="mt-2 w-full px-3 py-2 rounded-lg bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-red-300 text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2">
                ▶ Show why ${san} fails — play best line (${moveItem.bestMoveSan})
              </button>`
            : ''}
        </div>
      </div>

      <div class="border-t border-[#2a2a2e] pt-2.5 mt-1">
        <span class="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1.5">Jump to Move Breakdown:</span>
        <div class="flex flex-wrap gap-1 max-h-[100px] overflow-y-auto pr-1" id="dd-all-moves-nav">
          ${this.moveHistory.map((m, i) => {
            const pNum = i + 1;
            const isSel = pNum === plyIndex;
            return `
              <button onclick="window.app.scrubDeepDiveToPly(${pNum})" class="px-2 py-0.5 rounded text-[11px] font-mono font-semibold cursor-pointer transition-all ${
                isSel 
                  ? 'bg-blue-600 text-white shadow border border-blue-500' 
                  : 'bg-[#0d0d0f] text-zinc-300 border border-[#2a2a2e] hover:bg-[#1f1f23]'
              }">
                ${Math.ceil(pNum/2)}. ${m.san}
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  /**
   * Load the engine's best alternative after a Mistake/Blunder onto the branch board
   * so the student can see the concrete punishing / better line.
   * @param {number} plyIndex - Deep Dive ply of the bad move (1-based in history terms)
   */
  async showWhyMoveFails(plyIndex) {
    if (plyIndex < 1 || plyIndex > this.moveHistory.length) return;

    const moveItem = this.moveHistory[plyIndex - 1];
    if (!moveItem) return;

    // Position BEFORE the bad move
    const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    let fenBefore = START_FEN;
    if (plyIndex === 1) {
      fenBefore = START_FEN;
    } else if (this.moveHistory[plyIndex - 2]?.fen) {
      fenBefore = this.moveHistory[plyIndex - 2].fen;
    } else {
      const g = new Chess();
      for (let i = 0; i < plyIndex - 1; i++) {
        const m = this.moveHistory[i];
        if (m?.from && m?.to) g.move({ from: m.from, to: m.to, promotion: m.promotion || 'q' });
      }
      fenBefore = g.fen();
    }

    // Resolve best UCI: prefer stored bestMoveSan → analyze
    let bestUci = null;
    try {
      const candidates = await this.engine.analyzePosition(fenBefore, 3);
      if (candidates && candidates.length > 0) {
        // Prefer exact match to stored bestMoveSan if available
        if (moveItem.bestMoveSan) {
          const match = candidates.find(c => c.san === moveItem.bestMoveSan);
          bestUci = match ? match.moveUci : candidates[0].moveUci;
        } else {
          bestUci = candidates[0].moveUci;
        }
      }
    } catch (e) {
      console.warn('showWhyMoveFails analysis failed:', e);
    }

    if (!bestUci) {
      this.coach.speak('Could not compute the refutation line for this position.', 'concern', null, true);
      return;
    }

    // Scrub main line to the position BEFORE the bad move so branch candidates match
    await this.scrubDeepDiveToPly(plyIndex - 1);

    // Load the 10-ply continuation for the engine's best alternative
    this.selectedBranchMove = bestUci;
    this.generateBranchContinuation(bestUci);

    const altSan = moveItem.bestMoveSan || bestUci;
    this.coach.speak(
      `Here is why ${moveItem.san} fails. The stronger idea was ${altSan}. Step through the branch board to see the critical line.`,
      'concern',
      {
        rationale: `Instead of ${moveItem.san}, ${altSan} keeps (or improves) the evaluation and denies the opponent's key resources.`,
        enemyPlan: `After the inferior ${moveItem.san}, the opponent can punish the loose structure or material.`,
        warning: `Compare the branch continuation with what actually happened in the game.`
      },
      true
    );
  }

  getClassificationBadge(classification) {
    if (!classification) return '';
    const config = {
      'Brilliant': { text: 'Brilliant', style: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' },
      'Great': { text: 'Great', style: 'bg-blue-500/25 text-blue-300 border-blue-500/30' },
      'Best Move': { text: 'Best', style: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
      'Book': { text: 'Book', style: 'bg-amber-600/20 text-amber-300 border-amber-600/30' },
      'Excellent': { text: 'Excellent', style: 'bg-teal-500/20 text-teal-300 border-teal-500/30' },
      'Good': { text: 'Good', style: 'bg-zinc-700/40 text-zinc-300 border-zinc-700/50' },
      'Inaccuracy': { text: 'Inaccuracy', style: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30' },
      'Mistake': { text: 'Mistake', style: 'bg-orange-500/10 text-orange-400 border-orange-500/30' },
      'Blunder': { text: 'Blunder', style: 'bg-red-500/15 text-red-400 border-red-500/30' }
    };

    const cfg = config[classification];
    if (!cfg) return '';
    return `<span class="inline-flex items-center text-[9px] px-1.5 py-0.5 rounded border ${cfg.style} font-sans ml-1 font-semibold">${cfg.text}</span>`;
  }

  async loadBranchCandidates() {
    const branchContainer = document.getElementById('dd-branch-list');
    if (!branchContainer) return;

    branchContainer.innerHTML = '<div class="text-slate-400 text-sm animate-pulse p-4 text-center">Evaluating candidates with Stockfish...</div>';

    const currentFen = this.deepDiveGame.fen();
    const candidateMoves = await this.engine.analyzePosition(currentFen, 4);

    branchContainer.innerHTML = '';

    if (!candidateMoves.length) {
      branchContainer.innerHTML = '<div class="text-slate-500 text-sm p-4 text-center">No legal branch moves found.</div>';
      return;
    }

    const bestScore = candidateMoves[0]?.score ?? 0;

    const arrows = candidateMoves.map((cand) => {
      if (!cand.moveUci) return null;
      const diff = Math.max(0, bestScore - (cand.score ?? 0));
      let brush = 'green';
      let rank = 1;
      if (diff > 80) { brush = 'red'; rank = 4; }
      else if (diff > 35) { brush = 'yellow'; rank = 3; }
      else if (diff > 5) { brush = 'blue'; rank = 2; }

      return {
        from: cand.moveUci.substring(0, 2),
        to: cand.moveUci.substring(2, 4),
        rank: rank,
        brush: brush
      };
    }).filter(Boolean);

    this.mainLineBoard.setArrows(arrows);

    const tempChess = new Chess(currentFen);
    candidateMoves.forEach((cand, idx) => {
      let sanMove = cand.san;
      if (!sanMove && cand.moveUci) {
        const from = cand.moveUci.substring(0, 2);
        const to = cand.moveUci.substring(2, 4);
        const promotion = cand.moveUci.length > 4 ? cand.moveUci.substring(4, 5) : undefined;
        try {
          const testGame = new Chess(currentFen);
          const m = testGame.move({ from, to, promotion });
          if (m) sanMove = m.san;
        } catch (err) {}
      }
      if (!sanMove) sanMove = cand.moveUci;

      const diff = Math.max(0, bestScore - (cand.score ?? 0));
      let rank = 1;
      let tag = 'Best Move';
      let tagBg = 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
      let borderStyle = 'border-emerald-500/30';
      let evalColor = 'text-emerald-400';
      let ringColor = 'ring-emerald-500';
      let rankBadge = 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40';
      let arrowDot = 'bg-emerald-500';

      if (diff > 80) {
        rank = 4;
        tag = 'Suboptimal';
        tagBg = 'bg-rose-500/15 text-rose-400 border-rose-500/30';
        borderStyle = 'border-rose-500/30';
        evalColor = 'text-rose-400';
        ringColor = 'ring-rose-500';
        rankBadge = 'bg-rose-500/20 text-rose-400 border-rose-500/40';
        arrowDot = 'bg-rose-500';
      } else if (diff > 35) {
        rank = 3;
        tag = 'Alternative';
        tagBg = 'bg-amber-500/15 text-amber-400 border-amber-500/30';
        borderStyle = 'border-amber-500/30';
        evalColor = 'text-amber-400';
        ringColor = 'ring-amber-500';
        rankBadge = 'bg-amber-500/20 text-amber-400 border-amber-500/40';
        arrowDot = 'bg-amber-500';
      } else if (diff > 5) {
        rank = 2;
        tag = 'Excellent';
        tagBg = 'bg-blue-500/15 text-blue-400 border-blue-500/30';
        borderStyle = 'border-blue-500/30';
        evalColor = 'text-blue-400';
        ringColor = 'ring-blue-500';
        rankBadge = 'bg-blue-500/20 text-blue-400 border-blue-500/40';
        arrowDot = 'bg-blue-500';
      }

      const isSelected = this.selectedBranchMove === cand.moveUci;
      const div = document.createElement('div');
      div.className = `branch-item flex items-center justify-between p-2.5 px-3 rounded-lg bg-[#0d0d0f] border ${borderStyle} hover:border-blue-500/50 cursor-pointer shadow transition-all ${
        isSelected ? `ring-2 ${ringColor} bg-[#16161a]` : ''
      }`;

      div.innerHTML = `
        <div class="flex items-center gap-2.5">
          <div class="flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-full ${arrowDot} shrink-0 shadow-sm" title="Board Arrow Color"></span>
            <span class="w-5 h-5 rounded flex items-center justify-center font-mono font-bold text-xs border ${rankBadge}">${rank}</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="font-bold text-white text-sm font-mono">${sanMove}</span>
            <span class="text-[10px] font-semibold px-2 py-0.5 rounded border ${tagBg}">${tag}</span>
          </div>
        </div>
        <span class="font-mono text-xs font-semibold ${evalColor}">${cand.evalStr}</span>
      `;

      div.addEventListener('click', () => {
        this.selectedBranchMove = cand.moveUci;
        document.querySelectorAll('.branch-item').forEach(el => {
          el.classList.remove('ring-2', 'ring-emerald-500', 'ring-blue-500', 'ring-amber-500', 'ring-rose-500', 'bg-[#16161a]');
        });
        div.classList.add('ring-2', ringColor, 'bg-[#16161a]');

        this.generateBranchContinuation(cand.moveUci);
      });

      branchContainer.appendChild(div);
    });

    if (candidateMoves[0]) {
      this.selectedBranchMove = candidateMoves[0].moveUci;
      this.generateBranchContinuation(candidateMoves[0].moveUci);
    }
  }

  generateBranchContinuation(moveUci) {
    const fen = this.deepDiveGame.fen();
    this.continuationLine = this.engine.getContinuationLine(fen, moveUci, 10);
    this.branchPlyIndex = 0;
    this.scrubBranchPly(0);
  }

  scrubBranchPly(plyIndex) {
    if (!this.continuationLine.length) return;
    if (plyIndex < 0 || plyIndex >= this.continuationLine.length) return;

    this.branchPlyIndex = plyIndex;

    const plyItem = this.continuationLine[plyIndex];
    const branchGame = new Chess(plyItem.fen);

    this.branchBoard.setChessGame(branchGame);
    this.branchBoard.setOrientation(this.playerColor);

    const from = plyItem.moveUci.substring(0, 2);
    const to = plyItem.moveUci.substring(2, 4);
    this.branchBoard.setLastMove(from, to);

    const plyLabel = document.getElementById('branch-ply-label');
    if (plyLabel) {
      plyLabel.textContent = `Ply ${plyIndex + 1} / ${this.continuationLine.length} (${plyItem.moveSan})`;
    }

    this.renderContinuationTimeline();
  }

  renderContinuationTimeline() {
    const container = document.getElementById('dd-continuation-timeline');
    if (!container) return;

    container.innerHTML = '';

    if (!this.continuationLine || !this.continuationLine.length) {
      container.innerHTML = '<span class="text-zinc-500 text-xs">No continuation sequence loaded yet.</span>';
      return;
    }

    this.continuationLine.forEach((ply, idx) => {
      const button = document.createElement('button');
      const isActive = idx === this.branchPlyIndex;

      const isWhite = ply.color === 'w';
      const moveNum = Math.floor(idx / 2) + 1;
      const moveLabel = isWhite ? `${moveNum}. ${ply.moveSan}` : `${ply.moveSan}`;

      button.className = `px-2 py-1 text-[11px] rounded border font-mono transition-all cursor-pointer font-semibold ${
        isActive
          ? 'bg-cyan-500/25 text-cyan-300 border-cyan-500/40 shadow-sm'
          : 'bg-[#16161a] text-zinc-400 border-[#2a2a2e] hover:bg-[#252529] hover:text-zinc-200'
      }`;

      button.textContent = moveLabel;
      button.title = `Show Ply ${idx + 1}: ${ply.moveSan}`;
      button.addEventListener('click', () => {
        this.scrubBranchPly(idx);
      });
      container.appendChild(button);
    });
  }

  handleSaveGame() {
    const saved = Storage.saveGame({
      pgn: this.game.pgn(),
      moveHistory: this.moveHistory,
      playerColor: this.playerColor,
      difficulty: this.settings.difficulty,
      result: this.game.isGameOver() ? 'Completed' : 'Saved In-Progress'
    });

    if (saved) {
      this.coach.speak("Game saved successfully to LocalStorage! You can review it anytime in the Menu tab~ 💾", 'happy');
      this.renderSavedGamesList();
    }
  }

  loadSavedGameIntoDeepDive(gameId) {
    const gameRecord = Storage.getGameById(gameId);
    if (!gameRecord) return;

    this.moveHistory = gameRecord.moveHistory || [];
    this.currentPlyIndex = this.moveHistory.length;
    this.playerColor = gameRecord.playerColor || 'white';

    this.switchTab('deepdive');
    this.coach.speak(`Loaded "${gameRecord.title}" into Deep Dive review! Let's examine every key moment.`, 'tactical');
    this.scrubDeepDiveToPly(this.moveHistory.length);
  }

  /**
   * Parse a PGN string, rebuild moveHistory, and open Deep Dive for review.
   * Uses chess.js loadPgn — supports standard headers and move lists.
   */
  async importPgn() {
    const ta = document.getElementById('pgn-import-textarea');
    const status = document.getElementById('pgn-import-status');
    const raw = (ta?.value || '').trim();

    if (!raw) {
      if (status) {
        status.textContent = 'Paste a PGN first.';
        status.className = 'text-[11px] text-amber-400';
      }
      return;
    }

    try {
      const { moves: newHistory, finalFen } = parsePgnToHistory(raw);

      this.moveHistory = newHistory;
      this.currentPlyIndex = newHistory.length;
      this.playerAccuracyScores = [];
      this.gameActive = false;

      this.game.load(finalFen);
      if (this.gameBoard) {
        this.gameBoard.setChessGame(this.game);
        this.gameBoard.setInteractive(false);
      }

      if (status) {
        status.textContent = `Loaded ${newHistory.length} moves. Classifying with Stockfish…`;
        status.className = 'text-[11px] text-amber-400';
      }

      this.switchTab('deepdive');
      this.scrubDeepDiveToPly(newHistory.length);
      this.coach.speak(
        `PGN imported — ${newHistory.length} moves. Running Stockfish classification so Mistakes and Blunders light up in Deep Dive…`,
        'happy',
        null,
        true
      );

      const playerElo =
        this.settings.chessElo ||
        (this.settings.difficulty === 'Beginner'
          ? 1000
          : this.settings.difficulty === 'Master'
            ? 2200
            : 1500);

      // Classify in background; update UI as each move completes
      const accuracy = await classifyMoveHistory({
        engine: this.engine,
        moveHistory: this.moveHistory,
        playerElo,
        // Book check against prefix only (not full history including future moves)
        bookChecker: (san, idx, history) => {
          const prefix = history.slice(0, idx).map((m) => m.san);
          const test = [...prefix, san];
          for (const opening of OPENINGS_DATABASE) {
            if (test.length > opening.moves.length) continue;
            let match = true;
            for (let j = 0; j < test.length; j++) {
              if (opening.moves[j] !== test[j]) {
                match = false;
                break;
              }
            }
            if (match) return { isBook: true, openingName: opening.name };
          }
          return { isBook: false };
        },
        onProgress: (done, total) => {
          if (status) {
            status.textContent = `Classifying… ${done}/${total}`;
            status.className = 'text-[11px] text-amber-400';
          }
          if (this.deepDivePly > 0 && this.deepDivePly <= done) {
            this.updateDeepDiveCoachReview(this.deepDivePly);
            this.renderEvalGraph();
          }
        }
      });

      this.playerAccuracyScores = accuracy;

      if (status) {
        const blunders = this.moveHistory.filter((m) => m.classification === 'Blunder').length;
        const mistakes = this.moveHistory.filter((m) => m.classification === 'Mistake').length;
        status.textContent = `Done — ${newHistory.length} moves (${mistakes} mistakes, ${blunders} blunders).`;
        status.className = 'text-[11px] text-emerald-400';
      }

      this.scrubDeepDiveToPly(this.moveHistory.length);
      this.coach.speak(
        `Classification complete. Open Deep Dive and tap any Mistake or Blunder for “Show why this fails.”`,
        'supportive',
        null,
        true
      );
    } catch (err) {
      console.error('PGN import failed:', err);
      if (status) {
        status.textContent = 'Could not parse PGN. Check format and try again.';
        status.className = 'text-[11px] text-red-400';
      }
      this.coach.speak(
        'That PGN could not be parsed. Make sure it includes a valid move list.',
        'concern',
        null,
        true
      );
    }
  }

  renderSavedGamesList() {
    const container = document.getElementById('saved-games-list');
    if (!container) return;

    const savedGames = Storage.getSavedGames();
    container.innerHTML = '';

    if (!savedGames.length) {
      container.innerHTML = '<div class="text-slate-500 text-sm p-4 text-center">No saved games yet. Click "Save Game" during a match to store PGN history.</div>';
      return;
    }

    savedGames.forEach(g => {
      const card = document.createElement('div');
      card.className = 'p-4 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between shadow hover:border-slate-700 transition-all';

      card.innerHTML = `
        <div>
          <h4 class="font-bold text-slate-100 text-sm">${g.title}</h4>
          <p class="text-xs text-slate-400 mt-1">${g.date} • ${g.moveHistory.length} plies • Played as ${g.playerColor}</p>
        </div>
        <div class="flex items-center gap-2">
          <button class="btn-load-dd text-xs px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/30 font-medium cursor-pointer">Review in Deep Dive</button>
          <button class="btn-del-game text-xs px-2 py-1.5 rounded-lg bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 border border-rose-500/20 cursor-pointer">🗑️</button>
        </div>
      `;

      card.querySelector('.btn-load-dd')?.addEventListener('click', () => this.loadSavedGameIntoDeepDive(g.id));
      card.querySelector('.btn-del-game')?.addEventListener('click', () => {
        Storage.deleteGame(g.id);
        this.renderSavedGamesList();
      });

      container.appendChild(card);
    });
  }

  updateMoveTable() {
    const container = document.getElementById('move-history-table');
    if (!container) return;

    container.innerHTML = '';
    const turns = [];

    for (let i = 0; i < this.moveHistory.length; i += 2) {
      turns.push({
        turnNum: Math.floor(i / 2) + 1,
        white: this.moveHistory[i],
        black: this.moveHistory[i + 1] || null
      });
    }

    turns.forEach(t => {
      const row = document.createElement('div');
      row.className = 'grid grid-cols-3 text-xs py-1 px-2 hover:bg-slate-800/60 rounded border-b border-slate-800/40 text-slate-300 items-center';

      const whiteBadge = this.getClassificationBadge(t.white.classification);
      const blackBadge = t.black ? this.getClassificationBadge(t.black.classification) : '';

      row.innerHTML = `
        <span class="text-slate-500 font-mono">${t.turnNum}.</span>
        <span class="font-medium cursor-pointer hover:text-emerald-400 flex items-center ${this.currentPlyIndex === (t.turnNum * 2 - 1) ? 'text-emerald-400 font-bold' : ''}">${t.white.san}${whiteBadge}</span>
        <span class="font-medium cursor-pointer hover:text-emerald-400 flex items-center ${this.currentPlyIndex === (t.turnNum * 2) ? 'text-emerald-400 font-bold' : ''}">${t.black ? t.black.san : ''}${blackBadge}</span>
      `;

      container.appendChild(row);
    });

    container.scrollTop = container.scrollHeight;
  }

  highlightMoveTableRow(plyIndex) {
    this.updateMoveTable();
  }

  updateTurnIndicator(textOverride) {
    const btnWhyMove = document.getElementById('btn-why-move');
    if (btnWhyMove) {
      const opponentColor = this.playerColor === 'white' ? 'b' : 'w';
      const hasOpponentMove = this.moveHistory.some(m => m.color === opponentColor);
      if (hasOpponentMove && !this.sandboxMode && !this.refutationMode && this.gameActive) {
        btnWhyMove.classList.remove('hidden');
      } else {
        btnWhyMove.classList.add('hidden');
      }
    }

    const badge = document.getElementById('turn-badge');
    if (!badge) return;

    if (textOverride) {
      badge.textContent = textOverride;
      badge.className = 'text-xs font-semibold px-3 py-1 rounded-full bg-[#1e1e24] text-amber-400 border border-amber-500/20';
      return;
    }

    const turn = this.game.turn();
    const isWhiteTurn = turn === 'w';

    badge.textContent = isWhiteTurn ? "White's Turn" : "Black's Turn";
    badge.className = `text-xs font-semibold px-3 py-1 rounded-full border ${
      isWhiteTurn ? 'bg-slate-200 text-slate-900 border-slate-300' : 'bg-slate-900 text-slate-100 border-slate-700'
    }`;
  }

  async updateMatchMetrics(playerPlayedMove = null) {
    const fen = this.game.fen();

    if (this.game.isCheckmate()) {
      const loserIsWhite = this.game.turn() === 'w';
      const whiteWinProbMate = loserIsWhite ? 0 : 100;
      const mateEvalStr = loserIsWhite ? '-#0' : '+#0';

      const winProbVal = document.getElementById('win-prob-val');
      const winProbBar = document.getElementById('win-prob-bar');
      const displayWinProbMate = this.playerColor === 'black' ? (100 - whiteWinProbMate) : whiteWinProbMate;
      if (winProbVal) winProbVal.textContent = `${displayWinProbMate.toFixed(1)}%`;
      if (winProbBar) winProbBar.style.width = `${displayWinProbMate}%`;

      const evalScoreText = document.getElementById('eval-score-text');
      const evalBarWhite = document.getElementById('eval-bar-white');
      const evalBarBlack = document.getElementById('eval-bar-black');
      if (evalScoreText) evalScoreText.textContent = mateEvalStr;
      if (evalBarWhite && evalBarBlack) {
        evalBarWhite.style.width = `${whiteWinProbMate}%`;
        evalBarBlack.style.width = `${100 - whiteWinProbMate}%`;
      }

      const bestAccValMate = document.getElementById('best-acc-val');
      if (bestAccValMate) {
        if (this.playerAccuracyScores.length > 0) {
          const avgAccMate = Math.round(this.playerAccuracyScores.reduce((a, b) => a + b, 0) / this.playerAccuracyScores.length);
          bestAccValMate.textContent = `${avgAccMate}%`;
        } else {
          bestAccValMate.textContent = '100%';
        }
      }
      return;
    }

    const candidateMoves = await this.engine.analyzePosition(fen, 3);
    let topScore = 0;
    let evalStr = '0.00';

    if (candidateMoves && candidateMoves.length > 0) {
      topScore = candidateMoves[0].score || 0;
      evalStr = candidateMoves[0].evalStr || '0.00';

      if (playerPlayedMove) {
        const playerUci = playerPlayedMove.from + playerPlayedMove.to + (playerPlayedMove.promotion || '');
        const playedCand = candidateMoves.find(c => c.moveUci === playerUci || c.moveUci === playerUci.slice(0, 4));
        // Soft fallback only — accuracy here is secondary to the main classification path
        const playedScore = playedCand ? playedCand.score : (topScore - 40);

        const diff = Math.max(0, topScore - playedScore);
        const moveAcc = Math.max(15, Math.round(100 * Math.exp(-0.003 * diff)));
        this.playerAccuracyScores.push(moveAcc);
      }
    }

    const turnMultiplier = this.game.turn() === 'w' ? 1 : -1;
    const scoreFromWhite = topScore * turnMultiplier;

    let whiteWinProb = 100 / (1 + Math.exp(-0.004 * scoreFromWhite));
    whiteWinProb = Math.min(99, Math.max(1, Math.round(whiteWinProb * 10) / 10));

    const winProbVal = document.getElementById('win-prob-val');
    const winProbBar = document.getElementById('win-prob-bar');

    const displayWinProb = this.playerColor === 'black' ? (100 - whiteWinProb).toFixed(1) : whiteWinProb.toFixed(1);

    if (winProbVal) winProbVal.textContent = `${displayWinProb}%`;
    if (winProbBar) winProbBar.style.width = `${displayWinProb}%`;

    const evalScoreText = document.getElementById('eval-score-text');
    const evalBarWhite = document.getElementById('eval-bar-white');
    const evalBarBlack = document.getElementById('eval-bar-black');

    if (evalScoreText) evalScoreText.textContent = evalStr;
    if (evalBarWhite && evalBarBlack) {
      evalBarWhite.style.width = `${whiteWinProb}%`;
      evalBarBlack.style.width = `${100 - whiteWinProb}%`;
    }

    const bestAccVal = document.getElementById('best-acc-val');
    if (bestAccVal) {
      if (this.playerAccuracyScores.length > 0) {
        const avgAcc = Math.round(this.playerAccuracyScores.reduce((a, b) => a + b, 0) / this.playerAccuracyScores.length);
        bestAccVal.textContent = `${avgAcc}%`;
      } else {
        bestAccVal.textContent = '100%';
      }
    }
  }

  updateCapturedPieces() {
    const capturedWhiteContainer = document.getElementById('captured-white');
    const capturedBlackContainer = document.getElementById('captured-black');
    if (!capturedWhiteContainer || !capturedBlackContainer) return;

    const initialCounts = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const currentCounts = {
      w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
      b: { p: 0, n: 0, b: 0, r: 0, q: 0 }
    };

    const board = this.game.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const square = board[r][c];
        if (square && square.type !== 'k') {
          currentCounts[square.color][square.type]++;
        }
      }
    }

    let capturedWhiteHtml = '';
    Object.keys(initialCounts).forEach(type => {
      const missing = initialCounts[type] - currentCounts['w'][type];
      const pieceKey = 'w' + type.toUpperCase();
      for (let i = 0; i < missing; i++) {
        capturedWhiteHtml += `<div class="w-5 h-5 inline-block hover:scale-125 transition-transform cursor-default" title="Captured White ${type.toUpperCase()}">${getPieceSvg(pieceKey, this.settings.pieceStyle || 'cburnett')}</div>`;
      }
    });

    let capturedBlackHtml = '';
    Object.keys(initialCounts).forEach(type => {
      const missing = initialCounts[type] - currentCounts['b'][type];
      const pieceKey = 'b' + type.toUpperCase();
      for (let i = 0; i < missing; i++) {
        capturedBlackHtml += `<div class="w-5 h-5 inline-block hover:scale-125 transition-transform cursor-default" title="Captured Black ${type.toUpperCase()}">${getPieceSvg(pieceKey, this.settings.pieceStyle || 'cburnett')}</div>`;
      }
    });

    capturedWhiteContainer.innerHTML = capturedWhiteHtml || '<span class="text-xs text-zinc-500">None</span>';
    capturedBlackContainer.innerHTML = capturedBlackHtml || '<span class="text-xs text-zinc-500">None</span>';
  }

  updateTimelineProgress() {
    const progressBar = document.getElementById('timeline-progress-bar');
    const thumb = document.getElementById('timeline-thumb');
    const badge = document.getElementById('move-count-badge');

    const totalPlies = this.moveHistory.length;
    const pct = totalPlies > 0 ? (this.currentPlyIndex / totalPlies) * 100 : 100;

    if (progressBar) progressBar.style.width = `${pct}%`;
    if (thumb) thumb.style.left = `${pct}%`;
    if (badge) badge.textContent = `${totalPlies} Plies`;
  }

  initOpeningExplorerUI() {
    const sideFilter = document.getElementById('opening-side-filter');
    if (sideFilter) {
      sideFilter.addEventListener('change', () => {
        this.renderOpeningDropdown();
        this.renderOpeningExplorer();
      });
    }
    
    const select = document.getElementById('opening-select-dropdown');
    if (select) {
      select.addEventListener('change', (e) => {
        const val = e.target.value;
        const idx = OPENINGS_DATABASE.findIndex(op => op.id === val);
        if (idx !== -1) {
          this.openingIndex = idx;
          this.openingPly = 0;
          this.userFlippedOpeningBoard = false;
        }
        this.renderOpeningExplorer();
      });
    }

    this.renderOpeningDropdown();
    this.renderOpeningExplorer();
  }

  renderOpeningDropdown() {
    const select = document.getElementById('opening-select-dropdown');
    const sideFilter = document.getElementById('opening-side-filter');
    if (!select) return;
    
    let selectedSide = sideFilter ? sideFilter.value : 'white';
    if (selectedSide !== 'white' && selectedSide !== 'black') {
      selectedSide = 'white';
      if (sideFilter) sideFilter.value = 'white';
    }

    const mastered = JSON.parse(localStorage.getItem('hikari_mastered_openings') || '[]');
    const filteredOpenings = OPENINGS_DATABASE.filter(op => op.side === selectedSide);
    
    if (filteredOpenings.length === 0) {
      select.innerHTML = '<option value="">No openings found</option>';
      return;
    }

    const beginnerGroup = filteredOpenings.filter(op => op.tier === 'Beginner Core');
    const intermediateGroup = filteredOpenings.filter(op => op.tier !== 'Beginner Core');

    const formatOption = (op) => {
      const isMastered = mastered.includes(op.id);
      return `<option value="${op.id}">${isMastered ? '⭐ ' : ''}${op.eco} — ${op.name}</option>`;
    };

    let optionsHtml = '';
    if (beginnerGroup.length > 0) {
      optionsHtml += `<optgroup label="🌱 Beginner Core Repertoire">`;
      optionsHtml += beginnerGroup.map(formatOption).join('');
      optionsHtml += `</optgroup>`;
    }
    if (intermediateGroup.length > 0) {
      optionsHtml += `<optgroup label="🚀 Intermediate / Advanced">`;
      optionsHtml += intermediateGroup.map(formatOption).join('');
      optionsHtml += `</optgroup>`;
    }

    select.innerHTML = optionsHtml;
    
    const currentOp = OPENINGS_DATABASE[this.openingIndex];
    if (currentOp && currentOp.side === selectedSide) {
      select.value = currentOp.id;
    } else {
      const firstIdx = OPENINGS_DATABASE.findIndex(op => op.id === filteredOpenings[0].id);
      this.openingIndex = firstIdx !== -1 ? firstIdx : 0;
      this.openingPly = 0;
      this.userFlippedOpeningBoard = false;
      select.value = filteredOpenings[0].id;
    }
  }

  renderOpeningExplorer() {
    const ecoBadge = document.getElementById('opening-eco-badge');
    const sideBadge = document.getElementById('opening-side-badge');
    const tierBadge = document.getElementById('opening-tier-badge');
    const diffBadge = document.getElementById('opening-difficulty-badge');
    const titleHeader = document.getElementById('opening-title-header');
    const descText = document.getElementById('opening-desc-text');
    const plyCounter = document.getElementById('opening-ply-counter');
    const stepperChips = document.getElementById('opening-stepper-chips');
    const theoryText = document.getElementById('opening-theory-text');
    const keyIdeasUl = document.getElementById('opening-key-ideas');
    const plansContainer = document.getElementById('opening-plans-container');
    const whatIfContainer = document.getElementById('opening-whatif-container');
    const trapsContainer = document.getElementById('opening-traps-container');
    const commentaryEl = document.getElementById('opening-move-commentary');
    const evalBadge = document.getElementById('opening-move-eval-badge');
    const candContainer = document.getElementById('opening-candidates-container');

    if (this.openingIndex < 0 || this.openingIndex >= OPENINGS_DATABASE.length) {
      this.openingIndex = 0;
    }

    const op = OPENINGS_DATABASE[this.openingIndex] || OPENINGS_DATABASE[0];

    const masteredBtn = document.getElementById('opening-btn-mastered');
    const masteredLabel = document.getElementById('opening-mastered-label');
    const masteredStar = document.getElementById('opening-mastered-star');
    const masteredList = JSON.parse(localStorage.getItem('hikari_mastered_openings') || '[]');
    const isMastered = masteredList.includes(op.id);

    if (masteredBtn && masteredLabel) {
      if (isMastered) {
        masteredBtn.className = 'px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/50 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-sm';
        masteredLabel.textContent = 'Mastered Repertoire!';
        if (masteredStar) masteredStar.textContent = '⭐';
      } else {
        masteredBtn.className = 'px-3 py-1.5 rounded-lg bg-[#0d0d0f] hover:bg-amber-500/10 text-zinc-400 hover:text-amber-300 border border-[#2a2a2e] text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-sm';
        masteredLabel.textContent = 'Mark Mastered';
        if (masteredStar) masteredStar.textContent = '☆';
      }
    }

    if (ecoBadge) ecoBadge.textContent = op.eco;
    if (tierBadge) {
      tierBadge.textContent = op.tier || 'Beginner Core';
      tierBadge.className = op.tier === 'Beginner Core'
        ? 'px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold text-xs border border-emerald-500/30'
        : 'px-2.5 py-1 rounded bg-indigo-500/20 text-indigo-300 font-mono font-bold text-xs border border-indigo-500/30';
    }
    if (sideBadge) {
      sideBadge.textContent = op.side === 'black' ? 'Black Opening' : 'White Opening';
      sideBadge.className = op.side === 'black' 
        ? 'px-2.5 py-1 rounded bg-purple-500/20 text-purple-300 font-mono font-bold text-xs border border-purple-500/30'
        : 'px-2.5 py-1 rounded bg-blue-500/20 text-blue-300 font-mono font-bold text-xs border border-blue-500/30';
    }
    if (diffBadge) diffBadge.textContent = op.difficulty || 'Grandmaster';
    if (titleHeader) titleHeader.textContent = op.name;
    if (descText) descText.textContent = op.description;
    if (plyCounter) plyCounter.textContent = `Ply ${this.openingPly} / ${op.moves.length}`;

    if (stepperChips) {
      let chipsHtml = `
        <button class="opening-chip px-2.5 py-1 rounded text-xs font-mono font-bold transition-all cursor-pointer ${
          this.openingPly === 0 ? 'bg-blue-600 text-white shadow' : 'bg-[#1f1f23] text-zinc-300 hover:bg-[#2a2a30]'
        }" data-ply="0">Start</button>
      `;

      for (let i = 0; i < op.moves.length; i++) {
        const isCurrent = (this.openingPly === i + 1);
        const moveNum = Math.floor(i / 2) + 1;
        const prefix = (i % 2 === 0) ? `${moveNum}. ` : '';
        chipsHtml += `
          <button class="opening-chip px-2.5 py-1 rounded text-xs font-mono font-bold transition-all cursor-pointer ${
            isCurrent ? 'bg-blue-600 text-white shadow ring-1 ring-blue-400' : 'bg-[#1f1f23] text-zinc-300 hover:bg-[#2a2a30]'
          }" data-ply="${i + 1}">${prefix}${op.moves[i]}</button>
        `;
      }
      stepperChips.innerHTML = chipsHtml;
    }

    this.openingGame = new Chess();
    let lastFrom = null;
    let lastTo = null;

    for (let i = 0; i < this.openingPly; i++) {
      if (op.moves[i]) {
        try {
          const moveRes = this.openingGame.move(op.moves[i]);
          if (moveRes) {
            lastFrom = moveRes.from;
            lastTo = moveRes.to;
          }
        } catch (e) {
          console.warn('Opening move error:', op.moves[i], e);
        }
      }
    }

    if (this.openingBoard) {
      this.openingBoard.setChessGame(this.openingGame);
      this.openingBoard.setInteractive(false);

      if (!this.userFlippedOpeningBoard && this.openingPly === 0) {
        this.openingBoard.setOrientation(op.side === 'black' ? 'black' : 'white');
      }

      if (lastFrom && lastTo) {
        this.openingBoard.setLastMove(lastFrom, lastTo);
      } else {
        this.openingBoard.setLastMove(null, null);
      }
      this.openingBoard.renderBoard();

      if (this.openingPly < op.moves.length) {
        try {
          const nextSan = op.moves[this.openingPly];
          const testGame = new Chess(this.openingGame.fen());
          const testMove = testGame.move(nextSan);
          if (testMove) {
            this.openingBoard.setArrows([
              { from: testMove.from, to: testMove.to, rank: 1, brush: 'green' }
            ]);
          }
        } catch (err) {
          console.warn('Arrow generation error:', err);
        }
      }
    }

    if (theoryText) theoryText.textContent = op.theoryOverview || op.description;
    if (keyIdeasUl) {
      keyIdeasUl.innerHTML = op.keyIdeas.map(idea => `<li class="leading-relaxed">${idea}</li>`).join('');
    }

    if (plansContainer) {
      if (!op.keyPlans || op.keyPlans.length === 0) {
        plansContainer.innerHTML = '<div class="text-xs text-zinc-500 italic p-2">Standard development plans apply.</div>';
      } else {
        plansContainer.innerHTML = op.keyPlans.map(plan => `
          <div class="bg-[#0d0d0f] p-3.5 rounded-xl border border-[#2a2a2e] flex flex-col gap-2 hover:border-blue-500/40 transition-colors">
            <div class="flex items-center justify-between">
              <span class="font-extrabold text-blue-400 text-xs">${plan.title}</span>
              <span class="text-[10px] font-mono font-bold text-zinc-400 px-2 py-0.5 rounded bg-[#1f1f23] border border-[#2a2a2e]">Target: ${plan.target}</span>
            </div>
            <p class="text-xs text-zinc-300 leading-relaxed">${plan.description}</p>
            <div class="flex flex-wrap items-center gap-1.5 mt-1">
              <span class="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">Key Moves:</span>
              ${plan.recommendedMoves.map(m => `<span class="px-2 py-0.5 rounded bg-blue-500/10 text-blue-300 font-mono text-[11px] font-bold border border-blue-500/20">${m}</span>`).join('')}
            </div>
          </div>
        `).join('');
      }
    }

    if (whatIfContainer) {
      if (!op.whatIfScenarios || op.whatIfScenarios.length === 0) {
        whatIfContainer.innerHTML = '<div class="text-xs text-zinc-500 italic p-2">Standard theoretical responses apply.</div>';
      } else {
        whatIfContainer.innerHTML = op.whatIfScenarios.map((sc, idx) => `
          <div class="bg-[#0d0d0f] p-3.5 rounded-xl border border-[#2a2a2e] flex flex-col gap-2 hover:border-amber-500/40 transition-colors">
            <div class="flex items-center justify-between">
              <span class="font-extrabold text-amber-400 text-xs">${sc.title}</span>
              <span class="text-[10px] font-mono font-bold text-amber-300 px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/20">Scenario #${idx + 1}</span>
            </div>
            <div class="text-[11px] text-zinc-400 font-semibold bg-[#16161a] p-2 rounded border border-[#2a2a2e]">
              ⚡ <span class="text-zinc-200">Trigger:</span> ${sc.trigger}
            </div>
            <p class="text-xs text-zinc-300 leading-relaxed"><span class="font-bold text-emerald-400">Winning Strategy:</span> ${sc.strategy}</p>
            <div class="p-2 bg-amber-950/20 rounded border border-amber-800/30 text-xs text-amber-200/90 leading-relaxed">
              💡 <span class="font-bold text-amber-300">Coach Naomi Advice:</span> ${sc.advice}
            </div>
            <div class="flex flex-wrap items-center gap-1.5 mt-1">
              <span class="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">Counter Moves:</span>
              ${sc.counterMoves.map(m => `<span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 font-mono text-[11px] font-bold border border-emerald-500/20">${m}</span>`).join('')}
            </div>
          </div>
        `).join('');
      }
    }

    if (trapsContainer) {
      if (!op.commonTrapsAndMistakes || op.commonTrapsAndMistakes.length === 0) {
        trapsContainer.innerHTML = '<div class="text-xs text-zinc-500 italic p-3">No sharp immediate traps known for this solid variation. Focus on principled central development.</div>';
      } else {
        trapsContainer.innerHTML = op.commonTrapsAndMistakes.map(t => `
          <div class="bg-[#0d0d0f] p-3.5 rounded-xl border border-red-900/30 flex flex-col gap-2 hover:border-red-500/50 transition-colors">
            <div class="flex items-center justify-between">
              <span class="font-extrabold text-red-400 text-xs flex items-center gap-1.5">⚠️ ${t.trapName}</span>
              <span class="text-[10px] font-mono font-bold text-red-300 px-2 py-0.5 rounded bg-red-500/10 border border-red-500/20">Critical Trap</span>
            </div>
            <p class="text-xs text-zinc-300 leading-relaxed"><span class="font-bold text-zinc-200">The Danger:</span> ${t.description}</p>
            <div class="p-2.5 bg-red-950/30 rounded-lg border border-red-800/40 text-xs text-red-200/90 leading-relaxed flex items-start gap-1.5">
              <span>🎯</span>
              <div>
                <span class="font-bold text-red-300 block">How to punish or avoid:</span>
                ${t.punishment}
              </div>
            </div>
          </div>
        `).join('');
      }
    }

    if (commentaryEl) {
      if (this.openingPly === 0) {
        commentaryEl.innerHTML = `
          <p class="text-zinc-300">Starting position. Step forward or click any move chip in the sequence above to explore move-by-move annotations and GM candidate stats.</p>
        `;
        if (evalBadge) evalBadge.textContent = '0.00';
      } else {
        const comm = op.moveCommentary.find(c => c.ply === this.openingPly);
        if (comm) {
          if (evalBadge) evalBadge.textContent = comm.evalStr || '+0.20';
          commentaryEl.innerHTML = `
            <div class="flex items-center gap-2 mb-2 font-mono font-extrabold text-blue-400 text-sm border-b border-blue-900/50 pb-1">
              <span>Move ${Math.ceil(comm.ply / 2)}: ${comm.move}</span>
            </div>
            <div class="flex flex-col gap-2">
              <div class="p-2 bg-blue-950/50 rounded border border-blue-800/50 text-xs">
                <span class="font-bold text-blue-300">Why this is better:</span> ${comm.rationale || ''}
              </div>
              <div class="p-2 bg-purple-950/50 rounded border border-purple-800/50 text-xs">
                <span class="font-bold text-purple-300">Opponent Intention:</span> ${comm.enemyPlan || ''}
              </div>
              <div class="p-2 bg-amber-950/50 rounded border border-amber-800/50 text-xs">
                <span class="font-bold text-amber-300">Tactical Warning:</span> ${comm.warning || ''}
              </div>
            </div>
          `;
        } else {
          if (evalBadge) evalBadge.textContent = '+0.20';
          commentaryEl.innerHTML = `<p class="text-zinc-300">Move ${this.openingPly}: Continuation line in ${op.name}. Maintain active development!</p>`;
        }
      }
    }

    if (candContainer) {
      if (op.candidates.length === 0) {
        candContainer.innerHTML = '<div class="text-xs text-zinc-500 italic p-4 text-center">Main line fully explored.</div>';
      } else {
        let html = '';
        op.candidates.forEach(c => {
          const winW = c.winW ?? 40;
          const draw = c.draw ?? 35;
          const winB = c.winB ?? 25;

          html += `
            <div class="bg-[#0d0d0f] p-3 rounded-lg border border-[#2a2a2e] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:border-blue-500/40 transition-colors cursor-pointer lichess-candidate-move" data-san="${c.san}">
              <div class="flex items-center gap-3">
                <span class="font-mono font-extrabold text-blue-400 text-sm px-2.5 py-1 bg-blue-500/10 rounded border border-blue-500/20">${c.san}</span>
                <span class="text-xs text-zinc-300 font-medium">${c.name}</span>
              </div>
              <div class="flex items-center gap-2 w-full sm:w-auto">
                <span class="text-[10px] font-mono text-zinc-400 min-w-[60px]">${c.count} GM games</span>
                <div class="flex h-3.5 w-32 rounded overflow-hidden text-[9px] font-mono text-white text-center font-bold">
                  <div style="width:${winW}%" class="bg-emerald-600 flex items-center justify-center">${winW}%</div>
                  <div style="width:${draw}%" class="bg-zinc-600 flex items-center justify-center">${draw}%</div>
                  <div style="width:${winB}%" class="bg-red-600 flex items-center justify-center">${winB}%</div>
                </div>
              </div>
            </div>
          `;
        });
        candContainer.innerHTML = html;
      }
    }
  }

  updateOpeningDisplay() {
    const sanHistory = this.moveHistory.map(m => m.san);
    const info = OpeningExplorer.identifyOpening(sanHistory);

    const liveLabel = document.getElementById('live-opening-label');
    if (liveLabel) {
      if (info) {
        liveLabel.textContent = `${info.eco} — ${info.name}`;
      } else if (this.moveHistory.length === 0) {
        liveLabel.textContent = 'Standard Starting Position';
      } else {
        liveLabel.textContent = 'Custom Position';
      }
    }
  }

  /**
   * Render Centipawn Evaluation SVG Line Graph & Classification Badges Summary
   * FIXED: Handles empty/NaN data safely
   */
  renderEvalGraph() {
    const svg = document.getElementById('eval-graph-svg');
    if (!svg) {
      console.warn('⚠️ eval-graph-svg element not found');
      return;
    }

    // Reset move counts
    this.moveClassCounts = { 
      brilliant: 0, great: 0, best: 0, excellent: 0, 
      inaccuracy: 0, mistake: 0, blunder: 0 
    };

    const width = 600;
    const height = 40;
    const midY = height / 2;
    const maxCp = 1500;

    // SAFETY CHECK: If no moves in history, show empty state
    if (!this.moveHistory || this.moveHistory.length === 0) {
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.innerHTML = `
        <rect x="0" y="0" width="${width}" height="${height}" fill="#18181b" opacity="0.95"/>
        <text x="${width/2}" y="${midY + 5}" fill="#64748b" font-size="10" text-anchor="middle" font-family="monospace">No moves played yet</text>
      `;
      
      // Reset count badges
      ['count-brilliant', 'count-great', 'count-best', 'count-excellent', 
       'count-inaccuracy', 'count-mistake', 'count-blunder'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '0';
      });
      return;
    }

    // Build evaluation array from move history with SAFE fallbacks
    const evals = [0];
    let lastCp = 0;

    this.moveHistory.forEach((m, idx) => {
      let cp = lastCp;
      
      // SAFE: Check if score exists and is a valid number
      if (m.scoreFromWhite !== undefined && 
          m.scoreFromWhite !== null && 
          !isNaN(m.scoreFromWhite) && 
          isFinite(m.scoreFromWhite)) {
        cp = m.scoreFromWhite;
      } else {
        // Fallback: use a simple pattern based on move quality
        const wave = (Math.sin(idx * 0.8) * 50) + ((idx % 3 === 0) ? 40 : -20);
        cp = lastCp + Math.round(wave);
        cp = Math.max(-1000, Math.min(1000, cp));
      }
      
      // Ensure cp is a valid number
      cp = isNaN(cp) || !isFinite(cp) ? 0 : cp;
      lastCp = cp;
      evals.push(cp);

      // Count move classifications
      if (m.classification) {
        const cls = m.classification.toLowerCase();
        if (cls === 'brilliant') this.moveClassCounts.brilliant++;
        else if (cls === 'great') this.moveClassCounts.great++;
        else if (cls === 'best move' || cls === 'best') this.moveClassCounts.best++;
        else if (cls === 'excellent') this.moveClassCounts.excellent++;
        else if (cls === 'inaccuracy') this.moveClassCounts.inaccuracy++;
        else if (cls === 'mistake') this.moveClassCounts.mistake++;
        else if (cls === 'blunder') this.moveClassCounts.blunder++;
      } else {
        this.moveClassCounts.best++;
      }
    });

    // Update count labels
    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val || '0';
    };

    setEl('count-brilliant', this.moveClassCounts.brilliant);
    setEl('count-great', this.moveClassCounts.great);
    setEl('count-best', this.moveClassCounts.best);
    setEl('count-excellent', this.moveClassCounts.excellent);
    setEl('count-inaccuracy', this.moveClassCounts.inaccuracy);
    setEl('count-mistake', this.moveClassCounts.mistake);
    setEl('count-blunder', this.moveClassCounts.blunder);

    // If we have less than 2 data points, show a simple line
    if (evals.length < 2) {
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.innerHTML = `
        <rect x="0" y="0" width="${width}" height="${height}" fill="#18181b" opacity="0.95"/>
        <line x1="0" y1="${midY}" x2="${width}" y2="${midY}" stroke="#2563eb" stroke-width="2" opacity="0.5"/>
        <text x="${width/2}" y="${midY - 5}" fill="#64748b" font-size="10" text-anchor="middle">Analyzing position...</text>
      `;
      return;
    }

    // SAFE: Build points array with validation
    const totalPoints = evals.length;
    const points = evals.map((cp, idx) => {
      // Calculate x coordinate safely
      let x = (idx / Math.max(1, totalPoints - 1)) * width;
      if (isNaN(x) || !isFinite(x)) x = 0;
      
      // Calculate y coordinate safely
      const clamped = Math.max(-maxCp, Math.min(maxCp, cp || 0));
      const norm = clamped / maxCp;
      const compressed = Math.sign(norm) * Math.pow(Math.abs(norm), 0.75);
      let y = midY + compressed * (midY - 3);
      if (isNaN(y) || !isFinite(y)) y = midY;
      
      return { 
        x: parseFloat(x.toFixed(1)), 
        y: parseFloat(y.toFixed(1)), 
        cp: cp || 0, 
        ply: idx 
      };
    });

    // SAFE: Get first and last points with fallbacks
    const firstPoint = points[0] || { x: 0, y: midY };
    const lastPoint = points[points.length - 1] || { x: width, y: midY };
    
    // SAFE: Build points string with validation
    const validPoints = points.filter(p => 
      p.x !== undefined && p.x !== null && !isNaN(p.x) && isFinite(p.x) &&
      p.y !== undefined && p.y !== null && !isNaN(p.y) && isFinite(p.y)
    );
    
    const pointsStr = validPoints.map(p => `${p.x},${p.y}`).join(' L ');
    const pathD = `M ${firstPoint.x},${firstPoint.y} L ${pointsStr}`;

    // Build area paths with safety checks
    const blackAreaD = `M 0,0 L 0,${firstPoint.y} L ${pointsStr} L ${width},${lastPoint.y} L ${width},0 Z`;
    const whiteAreaD = `M 0,${height} L 0,${firstPoint.y} L ${pointsStr} L ${width},${lastPoint.y} L ${width},${height} Z`;

    // Generate circle markers safely
    let circlesHtml = '';
    validPoints.forEach(p => {
      // Skip if coordinates are invalid
      if (isNaN(p.x) || isNaN(p.y) || !isFinite(p.x) || !isFinite(p.y)) return;
      
      const isActive = p.ply === this.deepDivePly;
      const color = p.cp >= 0 ? '#10b981' : '#f43f5e';
      
      // SAFE: Only render if coordinates are within bounds
      if (p.x < 0 || p.x > width || p.y < 0 || p.y > height) return;
      
      if (isActive) {
        circlesHtml += `
          <circle cx="${p.x}" cy="${p.y}" r="6" fill="#38bdf8" fill-opacity="0.3" class="animate-ping"/>
          <circle cx="${p.x}" cy="${p.y}" r="4" fill="#38bdf8" stroke="#ffffff" stroke-width="1.5" class="cursor-pointer eval-point" data-ply="${p.ply}"/>
        `;
      } else {
        circlesHtml += `<circle cx="${p.x}" cy="${p.y}" r="2.5" fill="${color}" stroke="#0d0d0f" stroke-width="1" class="cursor-pointer hover:r-4 transition-all eval-point" data-ply="${p.ply}"/>`;
      }
    });

    // SAFE: Set SVG content with bounds checking
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.innerHTML = `
      <defs>
        <clipPath id="eval-clip">
          <rect x="0" y="0" width="${width}" height="${height}"/>
        </clipPath>
      </defs>
      <g clip-path="url(#eval-clip)">
        <path d="${blackAreaD}" fill="#18181b" opacity="0.95"/>
        <path d="${whiteAreaD}" fill="#f4f4f5" opacity="0.95"/>
        <path d="${pathD}" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        ${circlesHtml}
      </g>
    `;

    // Click handler for points to scrub Deep Dive position
    svg.onclick = (evt) => {
      const pointEl = evt.target.closest('.eval-point');
      if (pointEl && pointEl.dataset.ply !== undefined) {
        const targetPly = parseInt(pointEl.dataset.ply, 10);
        if (!isNaN(targetPly) && targetPly >= 0 && targetPly <= this.moveHistory.length) {
          this.scrubDeepDiveToPly(targetPly);
        }
      }
    };
  }

  updateThreatRadar(facts) {
    const listContainer = document.getElementById('threat-radar-list');
    if (!listContainer) return;

    if (!facts) {
      listContainer.innerHTML = `<div class="text-zinc-500 italic text-center py-4">No threat analysis available for this position.</div>`;
      return;
    }

    const currentTurn = this.game.turn(); // 'w' or 'b'
    const playerColorChar = this.playerColor === 'white' ? 'w' : 'b';
    const isPlayerTurn = currentTurn === playerColorChar;

    // Filter hanging pieces for player and opponent
    const playerHanging = facts.hangingPieces?.filter(h => h.color === playerColorChar) || [];
    const opponentHanging = facts.hangingPieces?.filter(h => h.color !== playerColorChar) || [];

    // Safety Index calculation (0 to 100)
    let safetyScore = 100;
    if (facts.inCheck) safetyScore -= 40;
    safetyScore -= playerHanging.length * 15;
    safetyScore -= (facts.forks?.length || 0) * 10;
    safetyScore = Math.max(5, safetyScore);

    let safetyColor = 'text-emerald-400';
    let safetyBg = 'bg-emerald-500';
    if (safetyScore < 50) {
      safetyColor = 'text-red-400';
      safetyBg = 'bg-red-500';
    } else if (safetyScore < 85) {
      safetyColor = 'text-amber-400';
      safetyBg = 'bg-amber-500';
    }

    let radarHtml = `
      <!-- Safety Bar -->
      <div class="flex flex-col gap-1.5 bg-[#0d0d0f] p-2.5 rounded-lg border border-[#2a2a2e]">
        <div class="flex items-center justify-between text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
          <span>King & Piece Security</span>
          <span class="${safetyColor} font-mono">${safetyScore}%</span>
        </div>
        <div class="h-2 w-full bg-zinc-800 rounded-full overflow-hidden">
          <div class="h-full ${safetyBg} transition-all duration-500" style="width: ${safetyScore}%"></div>
        </div>
      </div>
    `;

    // 1. Critical Threats (Checks, Forks, Pins, and Hanging Pieces)
    let threatItems = [];

    if (facts.inCheck) {
      threatItems.push(`
        <div class="flex items-start gap-2 p-2 rounded-lg bg-red-950/25 border border-red-500/20">
          <span class="text-sm">⚠️</span>
          <div>
            <div class="font-extrabold text-red-400">King is in Check!</div>
            <div class="text-[10px] text-zinc-400">You must legally address the check immediately. King safety is priority #1!</div>
          </div>
        </div>
      `);
    }

    // Player Hanging pieces (Hanging Own Pieces)
    if (playerHanging.length > 0) {
      playerHanging.forEach(h => {
        threatItems.push(`
          <div class="flex items-start gap-2 p-2 rounded-lg bg-red-950/25 border border-red-500/20">
            <span class="text-sm">🔴</span>
            <div>
              <div class="font-bold text-red-400">Hanging ${h.name} on ${h.square}</div>
              <div class="text-[10px] text-zinc-400">Vulnerable piece! Defend it, move it, or trade it off immediately.</div>
            </div>
          </div>
        `);
      });
    }

    // Forks
    if (facts.forks && facts.forks.length > 0) {
      const playerForks = facts.forks.filter(f => f.attackerColor !== playerColorChar);
      playerForks.forEach(f => {
        const targetNames = f.targets.map(t => `${t.name} on ${t.square}`).join(' and ');
        threatItems.push(`
          <div class="flex items-start gap-2 p-2 rounded-lg bg-red-950/25 border border-red-500/20">
            <span class="text-sm">⚔️</span>
            <div>
              <div class="font-bold text-red-400">Tactical Fork Active</div>
              <div class="text-[10px] text-zinc-400">Enemy ${f.attackerName} on ${f.attackerSquare} attacks both ${targetNames}!</div>
            </div>
          </div>
        `);
      });
    }

    if (threatItems.length > 0) {
      radarHtml += `
        <div class="flex flex-col gap-1.5">
          <div class="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Critical Threats</div>
          <div class="flex flex-col gap-2">${threatItems.join('')}</div>
        </div>
      `;
    } else {
      radarHtml += `
        <div class="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-950/15 border border-emerald-500/20 text-[11px] text-emerald-400 font-medium">
          <span>✓</span> No immediate tactile hazards or hanging pieces. Position is secure!
        </div>
      `;
    }

    // 2. Tactical Opportunities (Opponent Hanging pieces)
    if (opponentHanging.length > 0) {
      let oppItems = opponentHanging.map(h => `
        <div class="flex items-start gap-2 p-2 rounded-lg bg-emerald-950/25 border border-emerald-500/20">
          <span class="text-xs text-emerald-400">🎯</span>
          <div>
            <div class="font-bold text-emerald-400">Hanging Enemy ${h.name} on ${h.square}</div>
            <div class="text-[10px] text-zinc-400">This piece is undefended! Look for a tactic or free capture.</div>
          </div>
        </div>
      `).join('');

      radarHtml += `
        <div class="flex flex-col gap-1.5 mt-2">
          <div class="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Tactical Targets</div>
          <div class="flex flex-col gap-2">${oppItems}</div>
        </div>
      `;
    }

    // 3. Prophylaxis & Positional Guidance
    let prophylaxisAdvice = '';
    if (facts.centerControl) {
      const whiteCtr = facts.centerControl.white || 0;
      const blackCtr = facts.centerControl.black || 0;
      const playerCtr = playerColorChar === 'w' ? whiteCtr : blackCtr;
      const oppCtr = playerColorChar === 'w' ? blackCtr : whiteCtr;

      if (playerCtr > oppCtr) {
        prophylaxisAdvice = `You command the center (${playerCtr} vs ${oppCtr}). Maintain structural integrity and prepare flank breaks.`;
      } else if (oppCtr > playerCtr) {
        prophylaxisAdvice = `Opponent controls more center squares (${oppCtr} vs ${playerCtr}). Contest the center with pawn breaks or active minor pieces!`;
      } else {
        prophylaxisAdvice = `Symmetrical center control. Restrict the opponent's knight outposts and coordinate your heavy rooks on open files.`;
      }
    }

    radarHtml += `
      <!-- Educational Prophylaxis Block -->
      <div class="bg-blue-950/20 border border-blue-500/10 p-2.5 rounded-lg mt-1 text-[11px] leading-relaxed">
        <div class="font-extrabold text-blue-400 flex items-center gap-1 mb-1">
          <span>🛡️</span> Positional Prophylaxis:
        </div>
        <p class="text-zinc-300">${prophylaxisAdvice}</p>
      </div>
    `;

    listContainer.innerHTML = radarHtml;
  }

  startRefutationTraining() {
    if (this.refutationMode) return;

    this.refutationMode = true;
    this.refutationGameBackupFen = this.game.fen();
    this.refutationGameBackupHistory = JSON.parse(JSON.stringify(this.moveHistory));
    this.refutationGameBackupPly = this.currentPlyIndex;

    const banner = document.getElementById('refutation-banner');
    if (banner) banner.classList.remove('hidden');

    this.coach.speak("Entering Refutation Mode! Stockfish will now play the opponent's best response to punish your move. Try making moves to see if you can defend or discover why it fails!", 'surprised', null, true);

    this.triggerRefutationAiMove();
  }

  async triggerRefutationAiMove() {
    if (!this.gameActive || this.isAiThinking) return;

    this.isAiThinking = true;
    this.gameBoard.setInteractive(false);
    this.updateTurnIndicator('Thinking (Refutation)...');

    try {
      const result = await this.engine.getBestMove(this.game.fen(), 'HARD', 2000);
      const bestMoveUci = result.bestMove;

      if (bestMoveUci) {
        const from = bestMoveUci.substring(0, 2);
        const to = bestMoveUci.substring(2, 4);
        const promotion = bestMoveUci.length > 4 ? bestMoveUci.substring(4, 5) : undefined;

        const moveRes = this.game.move({ from, to, promotion });
        if (moveRes) {
          this.gameBoard.setLastMove(from, to);
          this.gameBoard.renderBoard();
          this.updateTurnIndicator("Your Turn to Defend!");

          const facts = FactsEngine.analyze(this.game);
          this.updateThreatRadar(facts);

          this.coach.speak(`The opponent plays ${moveRes.san}! This is the critical threat. How do you respond?`, 'concern', {
            rationale: `This is the strongest refutation move. It exploits the loose squares or coordinate gaps left by your previous move.`,
            enemyPlan: `Looking to infiltrate your position or capture key assets.`,
            warning: `Take your time to calculate a defensive response.`
          }, true);
        }
      }
    } catch (e) {
      console.error('Error in Refutation AI move:', e);
    } finally {
      this.isAiThinking = false;
      this.gameBoard.setInteractive(true);
    }
  }

  exitRefutationTraining() {
    if (!this.refutationMode) return;

    this.refutationMode = false;
    this.game.load(this.refutationGameBackupFen);
    this.moveHistory = this.refutationGameBackupHistory;
    this.currentPlyIndex = this.refutationGameBackupPly;

    const banner = document.getElementById('refutation-banner');
    if (banner) banner.classList.add('hidden');

    this.gameBoard.setChessGame(this.game);
    this.gameBoard.setInteractive(true);
    this.updateTurnIndicator();
    this.updateMoveTable();
    this.updateMatchMetrics();
    this.updateCapturedPieces();

    const facts = FactsEngine.analyze(this.game);
    this.updateThreatRadar(facts);

    this.coach.speak("Returned to live game position! Let's continue calculated play.", 'happy', null, true);
  }

  toggleSandboxMode() {
    if (this.sandboxMode) {
      this.exitSandboxMode();
    } else {
      if (this.refutationMode) {
        this.exitRefutationTraining();
      }
      
      this.sandboxMode = true;
      this.sandboxBackupFen = this.game.fen();
      this.sandboxBackupHistory = JSON.parse(JSON.stringify(this.moveHistory));
      this.sandboxBackupPly = this.currentPlyIndex;
      this.sandboxMoves = [];

      const banner = document.getElementById('sandbox-banner');
      if (banner) banner.classList.remove('hidden');

      const movesLine = document.getElementById('sandbox-moves-line');
      if (movesLine) {
        movesLine.textContent = "Moves: None";
      }

      this.gameBoard.setChessGame(this.game);
      this.gameBoard.setInteractive(true);
      this.updateTurnIndicator('SANDBOX ACTIVE');

      const evalText = document.getElementById('sandbox-eval-text');
      if (evalText) evalText.textContent = '0.0';

      this.coach.speak("Entering 'What If' Calculation Sandbox! Play out alternative moves for both sides freely to visualize variants. Your original game remains perfectly safe!", 'happy', null, true);
    }
  }

  exitSandboxMode() {
    if (!this.sandboxMode) return;

    this.sandboxMode = false;
    this.game.load(this.sandboxBackupFen);
    this.moveHistory = this.sandboxBackupHistory;
    this.currentPlyIndex = this.sandboxBackupPly;

    const banner = document.getElementById('sandbox-banner');
    if (banner) banner.classList.add('hidden');

    this.gameBoard.setChessGame(this.game);
    this.gameBoard.setInteractive(true);
    this.updateTurnIndicator();
    this.updateMoveTable();
    this.updateMatchMetrics();
    this.updateCapturedPieces();

    const facts = FactsEngine.analyze(this.game);
    this.updateThreatRadar(facts);

    this.coach.speak("Exited Sandbox! We are back in the live game position.", 'happy', null, true);
  }

  async explainOpponentMove() {
    if (this.moveHistory.length === 0) return;
    
    const playerIsWhite = this.playerColor === 'white';
    const opponentColor = playerIsWhite ? 'b' : 'w';
    
    let lastOppMove = null;
    let plyIndex = -1;
    for (let i = this.moveHistory.length - 1; i >= 0; i--) {
      if (this.moveHistory[i].color === opponentColor) {
        lastOppMove = this.moveHistory[i];
        plyIndex = i + 1;
        break;
      }
    }
    
    if (!lastOppMove) {
      this.coach.speak("The opponent hasn't made a move yet for me to analyze!", 'concern', null, true);
      return;
    }

    this.coach.speak(`Analyzing the opponent's move ${lastOppMove.san}... Let's see what they are aiming for!`, 'happy', null, true);

    try {
      const tempGame = new Chess();
      for (let i = 0; i < plyIndex - 1; i++) {
        tempGame.move(this.moveHistory[i].uci || this.moveHistory[i].san);
      }
      
      const fenBefore = tempGame.fen();
      tempGame.move(lastOppMove.uci || lastOppMove.san);
      const fenAfter = tempGame.fen();
      
      const facts = FactsEngine.analyze(tempGame);
      
      let explanation = {
        text: `Opponent played ${lastOppMove.san}.`,
        beginnerInsight: `The opponent moved their piece to ${lastOppMove.san}. This attempts to claim space or put pressure on your position. Keep scanning your pieces to ensure they are defended.`,
        advancedInsight: `With ${lastOppMove.san}, the opponent is reorganizing their coordinate structures or contesting key diagonals. Prophylaxis may be required to maintain your spatial control.`,
        enemyPlan: `They are aiming to build pressure or create counterplay on the board.`,
        warning: `Watch out for any loose pieces in your camp.`
      };

      if (this.llmCoach) {
        explanation = await this.llmCoach.getDeepExplanation({
          san: lastOppMove.san,
          classification: 'good',
          isBook: false,
          bestMoveSan: '',
          bestLineSan: ''
        }, tempGame, facts);
        
        explanation.text = `The opponent played ${lastOppMove.san}. Here is their strategic idea:`;
      }
      
      this.coach.speak(`Here is my analysis of ${lastOppMove.san}!`, 'concern', explanation, true);
    } catch (e) {
      console.error('Error explaining opponent move:', e);
      this.coach.speak(`They played ${lastOppMove.san}. Make sure your pieces are defended and search for a solid reply!`, 'concern', null, true);
    }
  }

  /**
   * Temporarily load position before the error; student must play the better move.
   * On success, restore live game and resume AI.
   */
  async startLessonPractice({ fenBefore, bestUci, bestMoveSan, playedSan }) {
    const { isCorrectPracticeMove } = await import('./lessonCard.js');
    this.lessonPracticeMode = true;
    this.lessonPractice = {
      fenBefore,
      bestUci,
      bestMoveSan,
      playedSan,
      backupFen: this.game.fen(),
      backupInteractive: this.gameActive
    };

    try {
      this.game.load(fenBefore);
      this.gameBoard.setChessGame(this.game);
      this.gameBoard.setInteractive(true);
      this.gameBoard.clearArrows();
      if (bestUci && bestUci.length >= 4) {
        // subtle hint: dest square only would be too easy — show nothing, force calculation
      }
      this.coach.speak(
        `Practice: find ${bestMoveSan || 'the better move'} instead of ${playedSan}.`,
        'supportive',
        null,
        true
      );

      // Intercept next move via one-shot wrapper
      const originalOnMove = this._practiceOriginalOnMove;
      this.gameBoard.setOnMove?.(null);
      const handler = async (move) => {
        if (!this.lessonPracticeMode) return;
        if (isCorrectPracticeMove(move, bestUci)) {
          this.coach.speak(`Correct — ${bestMoveSan}! Internalize that idea.`, 'happy', null, true);
          this.endLessonPractice(true);
        } else {
          this.coach.speak(
            `Not yet. You played ${move.san}. Look for ${bestMoveSan}.`,
            'concern',
            null,
            true
          );
          // Undo wrong try
          this.game.undo();
          this.gameBoard.setChessGame(this.game);
        }
      };
      // Board uses constructor callback — use handlePlayerMove gate instead
      this._lessonPracticeHandler = handler;
    } catch (e) {
      console.error('Lesson practice failed:', e);
      this.endLessonPractice(false);
    }
  }

  endLessonPractice(success) {
    if (!this.lessonPractice) {
      this.lessonPracticeMode = false;
      return;
    }
    const { backupFen } = this.lessonPractice;
    this.lessonPracticeMode = false;
    this.lessonPractice = null;
    this._lessonPracticeHandler = null;

    try {
      this.game.load(backupFen);
      this.gameBoard.setChessGame(this.game);
      this.gameBoard.setInteractive(this.gameActive);
    } catch (e) {
      console.warn(e);
    }

    if (success) {
      const isAiTurn =
        (this.playerColor === 'white' && this.game.turn() === 'b') ||
        (this.playerColor === 'black' && this.game.turn() === 'w');
      if (isAiTurn && this.gameActive) {
        setTimeout(() => this.triggerAiMove(), 800);
      }
    } else {
      const isAiTurn =
        (this.playerColor === 'white' && this.game.turn() === 'b') ||
        (this.playerColor === 'black' && this.game.turn() === 'w');
      if (isAiTurn && this.gameActive) {
        setTimeout(() => this.triggerAiMove(), 800);
      }
    }
  }

  /**
   * Daily / due puzzle from blunder bank.
   */
  async startDuePuzzle() {
    const { PuzzleBank } = await import('./puzzleBank.js');
    const { isCorrectPracticeMove } = await import('./lessonCard.js');
    const due = PuzzleBank.getDue(1);
    if (!due.length) {
      this.coach.speak('No puzzles due. Play more games — your mistakes become your training set.', 'happy', null, true);
      return;
    }
    const pz = due[0];
    this.activePuzzle = pz;
    this.lessonPracticeMode = true;
    this.lessonPractice = {
      fenBefore: pz.fen,
      bestUci: pz.bestUci,
      bestMoveSan: pz.bestMoveSan,
      playedSan: pz.playedSan,
      backupFen: this.game.fen(),
      puzzleId: pz.id
    };

    this.switchTab('play');
    this.game.load(pz.fen);
    this.gameBoard.setChessGame(this.game);
    this.gameBoard.setOrientation(pz.orientation || this.playerColor);
    this.gameBoard.setInteractive(true);
    this.gameActive = false; // don't run AI during puzzle
    this.coach.speak(
      pz.principle
        ? `Puzzle: ${pz.principle}`
        : `Find the better move (you once played ${pz.playedSan}).`,
      'tactical',
      null,
      true
    );
    this._lessonPracticeHandler = async (move) => {
      if (isCorrectPracticeMove(move, pz.bestUci)) {
        PuzzleBank.recordAttempt(pz.id, true);
        this.coach.speak(`Solved! ${pz.bestMoveSan || move.san}`, 'happy', null, true);
        this.activePuzzle = null;
        this.lessonPracticeMode = false;
        this._lessonPracticeHandler = null;
        this.refreshPuzzleDueBadge();
      } else {
        PuzzleBank.recordAttempt(pz.id, false);
        this.coach.speak(`Not this time. Hint: ${pz.bestMoveSan || 'recalculate checks and captures.'}`, 'concern', null, true);
        this.game.undo();
        this.gameBoard.setChessGame(this.game);
        this.refreshPuzzleDueBadge();
      }
    };
  }

  refreshPuzzleDueBadge() {
    import('./puzzleBank.js').then(({ PuzzleBank }) => {
      const n = PuzzleBank.countDue();
      const el = document.getElementById('puzzle-due-count');
      if (el) el.textContent = String(n);
      const btn = document.getElementById('btn-start-puzzle');
      if (btn) btn.disabled = n === 0;
    }).catch(() => {});
  }

  async initTrapTrainerUI() {
    try {
      const { OPENING_TRAPS } = await import('./traps.js');
      const sel = document.getElementById('trap-select');
      if (!sel) return;
      sel.innerHTML = OPENING_TRAPS.map(
        (t) =>
          `<option value="${t.id}">${t.level === 'beginner' ? '●' : '◆'} ${t.name}</option>`
      ).join('');
      this.updateTrapPreview();
    } catch (e) {
      console.warn('Trap trainer UI init failed:', e);
    }
  }

  async updateTrapPreview() {
    const { getTrapById } = await import('./traps.js');
    const id = document.getElementById('trap-select')?.value;
    const t = id ? getTrapById(id) : null;
    const el = document.getElementById('trap-principle-preview');
    if (!el) return;
    if (!t) {
      el.textContent = 'Select a trap to see the principle.';
      return;
    }
    el.innerHTML = `<span class="text-rose-300 font-semibold">${t.mode === 'defend' ? 'Defend' : 'Punish'}</span> · <span class="text-zinc-400">${t.opening}</span><br>${t.principle}`;
  }

  /**
   * Load trap critical position on the live board; student must play the safe move.
   */
  async startTrapDrill(trapId) {
    const { getTrapById, applySetupMoves } = await import('./traps.js');
    const { isCorrectPracticeMove } = await import('./lessonCard.js');
    const trap = getTrapById(trapId);
    if (!trap) return;

    const status = document.getElementById('trap-drill-status');
    try {
      const g = new Chess();
      applySetupMoves(g, trap.setupMoves);
      const fen = g.fen();

      this.switchTab('play');
      this.gameActive = false;
      this.lessonPracticeMode = true;
      this.lessonPractice = {
        fenBefore: fen,
        bestUci: trap.safeUci,
        bestMoveSan: trap.safeSan,
        playedSan: trap.baitSan,
        backupFen: this.game.fen(),
        trapId: trap.id
      };

      this.game.load(fen);
      this.gameBoard.setChessGame(this.game);
      this.gameBoard.setOrientation(trap.orientation || this.playerColor);
      this.gameBoard.setInteractive(true);
      this.gameBoard.clearArrows();

      if (status) {
        status.textContent = `Find ${trap.safeSan} — avoid ${trap.baitSan}`;
        status.className = 'text-[11px] text-rose-300 self-center';
      }

      this.coach.speak(
        `${trap.name}: ${trap.principle}`,
        'concern',
        {
          rationale: `Correct move: ${trap.safeSan}. The bait ${trap.baitSan} is what many players play automatically.`,
          enemyPlan: trap.ifYouFail,
          warning: 'Calculate checks, captures, and threats before the natural-looking move.'
        },
        true
      );

      this._lessonPracticeHandler = async (move) => {
        const uci = move.from + move.to + (move.promotion || '');
        if (isCorrectPracticeMove(move, trap.safeUci) || move.san === trap.safeSan) {
          this.coach.speak(
            `Correct — ${trap.safeSan}! ${trap.principle}`,
            'happy',
            null,
            true
          );
          if (status) {
            status.textContent = 'Solved ✓';
            status.className = 'text-[11px] text-emerald-400 self-center';
          }
          // Optional: bank as puzzle for spaced review
          try {
            const { PuzzleBank } = await import('./puzzleBank.js');
            PuzzleBank.add({
              fen,
              bestUci: trap.safeUci,
              bestMoveSan: trap.safeSan,
              playedSan: trap.baitSan,
              classification: 'Trap',
              principle: trap.principle,
              orientation: trap.orientation || 'white'
            });
            this.refreshPuzzleDueBadge();
          } catch {
            /* ignore */
          }
          this.lessonPracticeMode = false;
          this._lessonPracticeHandler = null;
          this.lessonPractice = null;
        } else if (move.san === trap.baitSan || uci === trap.baitUci) {
          this.coach.speak(
            `That's the trap! ${trap.ifYouFail}`,
            'concern',
            { rationale: `You needed ${trap.safeSan}.`, warning: trap.principle },
            true
          );
          this.game.undo();
          this.gameBoard.setChessGame(this.game);
          if (status) {
            status.textContent = `Bait played — try ${trap.safeSan}`;
            status.className = 'text-[11px] text-amber-400 self-center';
          }
        } else {
          this.coach.speak(
            `Not the key idea. Look for ${trap.safeSan}.`,
            'concern',
            null,
            true
          );
          this.game.undo();
          this.gameBoard.setChessGame(this.game);
        }
      };
    } catch (e) {
      console.error('Trap drill failed:', e);
      if (status) {
        status.textContent = 'Could not load trap position.';
        status.className = 'text-[11px] text-red-400 self-center';
      }
      this.coach.speak('This trap position failed to load. Try another.', 'concern', null, true);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.hikariApp = new VanguardChessApp();
});
