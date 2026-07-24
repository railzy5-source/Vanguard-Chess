/**
 * LLM Coach Module
 * ------------------------------------------------------------------
 * Calls a Cloudflare Worker (see /worker) to get deep, LLM-written coaching
 * commentary grounded in real Stockfish facts (classification, best line,
 * hanging pieces, material). The worker holds the real API key server-side —
 * this file never sees or stores a secret, unlike the earlier direct-from-
 * browser attempt.
 *
 * If the worker isn't deployed yet, is unreachable, times out, or fails
 * repeatedly, this class transparently falls back to a solid built-in
 * heuristic explanation so the app never breaks or hangs.
 */

// Set this to your deployed worker URL (see worker/README.md, step 2).
// Leave blank to skip LLM calls entirely and always use the heuristic coach.
const WORKER_URL = 'https://vanguard-chess-coach.railzy5.workers.dev';

const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export class LLMCoach {
  constructor() {
    this.cache = new Map();
    this.cacheTTL = 24 * 60 * 60 * 1000; // 24 hours

    this.lastRequestTime = 0;
    this.minRequestInterval = 1500;
    this.failureCount = 0;
    this.maxFailures = 3;
    this.requestTimeoutMs = 12000;
    
    // Track if worker is available
    this.workerAvailable = false;
    this.workerChecked = false;
  }

  isReady() {
    // Check if we should use LLM
    if (typeof WORKER_URL !== 'string' || WORKER_URL.trim().length === 0) {
      return false;
    }
    
    // If we've checked and worker is available, use it
    if (this.workerChecked) {
      return this.workerAvailable && this.failureCount < this.maxFailures;
    }
    
    // First check - assume available until proven otherwise
    return this.failureCount < this.maxFailures;
  }

  /**
   * Generate a deep coaching explanation for a move. Always resolves (never
   * throws) - falls back to the heuristic explanation on any failure.
   * @param {object} moveResult - { san, piece, isCapture, isCheck, isCheckmate, isBook, openingName, classification, bestMoveSan, bestLineSan }
   * @param {import('chess.js').Chess} game
   * @param {object} facts - output of FactsEngine.analyze(game)
   */
  async getDeepExplanation(moveResult, game, facts) {
    // If not ready or no game, return fallback immediately
    if (!this.isReady() || !game) {
      return this.getFallbackExplanation(moveResult, facts);
    }

    const cacheKey = this.getCacheKey(moveResult, game);
    const cached = this.getCached(cacheKey);
    if (cached) return cached;

    const now = Date.now();
    const wait = this.minRequestInterval - (now - this.lastRequestTime);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));

    try {
      const payload = this.buildPayload(moveResult, game, facts);
      const explanation = await this.callWorker(payload);
      
      // Mark worker as available
      this.workerAvailable = true;
      this.workerChecked = true;
      
      this.setCached(cacheKey, explanation);
      this.failureCount = 0;
      this.lastRequestTime = Date.now();
      return explanation;
    } catch (error) {
      this.failureCount++;
      this.lastRequestTime = Date.now();
      
      // If we've failed multiple times, mark worker as unavailable
      if (this.failureCount >= this.maxFailures) {
        this.workerAvailable = false;
        this.workerChecked = true;
        console.warn(`LLM Coach: Worker disabled after ${this.failureCount} failures`);
      } else {
        console.warn(`LLM Coach: worker request failed (${this.failureCount}/${this.maxFailures}):`, error.message || error);
      }
      
      return this.getFallbackExplanation(moveResult, facts);
    }
  }

  buildPayload(moveResult, game, facts) {
    const piece = moveResult.piece || 'p';
    const hangingOpponent = (facts?.hangingPieces || []).filter(h => !h.isOwnerTurn);
    const hangingOwn = (facts?.hangingPieces || []).filter(h => h.isOwnerTurn);

    let materialSummary = '';
    if (facts && typeof facts.materialDelta === 'number' && facts.materialDelta !== 0) {
      const pawns = (Math.abs(facts.materialDelta) / 100).toFixed(1);
      materialSummary = facts.materialDelta > 0 ? `White is up ${pawns} pawns of material` : `Black is up ${pawns} pawns of material`;
    }

    return {
      san: moveResult.san || '',
      classification: moveResult.classification || 'Good',
      turn: game.turn() === 'w' ? 'White' : 'Black',
      pieceName: PIECE_NAMES[piece] || 'piece',
      isBook: !!moveResult.isBook,
      openingName: moveResult.openingName || '',
      isCapture: !!moveResult.isCapture,
      isCheck: !!moveResult.isCheck,
      isCheckmate: !!moveResult.isCheckmate,
      bestMoveSan: moveResult.bestMoveSan || '',
      bestLineSan: moveResult.bestLineSan || '',
      hangingOwn: hangingOwn.length ? `Your ${hangingOwn[0].name} on ${hangingOwn[0].square} is currently undefended.` : '',
      hangingOpponent: hangingOpponent.length ? `The opponent's ${hangingOpponent[0].name} on ${hangingOpponent[0].square} is currently undefended.` : '',
      materialSummary,
      fen: game.fen()
    };
  }

  async callWorker(payload) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    try {
      const url = `${WORKER_URL.replace(/\/$/, '')}/explain`;
      
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      if (!res.ok) {
        let errBody = {};
        try {
          errBody = await res.json();
        } catch (e) {
          // If response is not JSON, use status text
          errBody = { error: res.statusText || `HTTP ${res.status}` };
        }
        throw new Error(errBody.error || `Worker responded with ${res.status}`);
      }

      const data = await res.json();
      return {
        text: data.rationale || data.text || '',
        rationale: data.rationale || data.text || '',
        enemyPlan: data.enemyPlan || '',
        warning: data.warning || ''
      };
    } catch (error) {
      // If it's an AbortError, provide a more specific message
      if (error.name === 'AbortError') {
        throw new Error('Request timed out');
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Built-in heuristic explanation used whenever the LLM worker is not
   * configured, unreachable, or failing. Grounded in real FactsEngine data
   * (hanging pieces, material) rather than pure genericisms.
   */
  getFallbackExplanation(moveResult, facts) {
    const san = moveResult.san || '...';
    const classification = moveResult.classification || 'Good';
    const isBook = moveResult.isBook || false;
    const openingName = moveResult.openingName || '';
    const isCapture = moveResult.isCapture || false;
    const isCheck = moveResult.isCheck || false;
    const isCheckmate = moveResult.isCheckmate || false;
    const bestMoveSan = moveResult.bestMoveSan || '';
    const bestLineSan = moveResult.bestLineSan || '';

    let factAdvice = '';
    let factWarning = '';
    if (facts) {
      const hangingOpponent = facts.hangingPieces?.filter(h => !h.isOwnerTurn) || [];
      const hangingCurrent = facts.hangingPieces?.filter(h => h.isOwnerTurn) || [];

      if (hangingOpponent.length > 0) {
        const h = hangingOpponent[0];
        factAdvice = `The opponent's ${h.name} on ${h.square} is currently hanging.`;
      } else if (hangingCurrent.length > 0) {
        const h = hangingCurrent[0];
        factWarning = `Your ${h.name} on ${h.square} is currently undefended.`;
      }
    }

    if (isCheckmate) {
      return {
        text: `Checkmate! ${san} finishes the game.`,
        rationale: `The enemy king has no escape square, no way to block, and no way to capture the checking piece.`,
        enemyPlan: `No defensive resources were left.`,
        warning: ``
      };
    }

    if (isBook && openingName) {
      return {
        text: `Book move: ${san} (${openingName}).`,
        rationale: `This follows established opening theory — principled development and central control.`,
        enemyPlan: `Expect a challenge to your center with a pawn break soon.`,
        warning: factWarning || `Keep your pieces coordinated and avoid overextending.`
      };
    }

    const lineNote = bestLineSan ? ` The engine's main line here runs ${bestLineSan}.` : '';
    const betterNote = (bestMoveSan && bestMoveSan !== san) ? ` ${bestMoveSan} was rated higher here.` : '';

    const byClass = {
      'Brilliant': `${san} is a brilliant, only-move-caliber tactical strike.${lineNote}`,
      'Best Move': `${san} is the engine's top choice in this position.${lineNote}`,
      'Excellent': `${san} is a strong move that improves your coordination and control.${lineNote}`,
      'Good': `${san} is a sound, reasonable move.${betterNote}`,
      'Inaccuracy': `${san} lets go of some advantage.${betterNote}`,
      'Mistake': `${san} gives back real advantage.${betterNote}`,
      'Blunder': `${san} is a serious blunder.${betterNote}`
    };

    const rationale = (byClass[classification] || `${san} keeps the game going.${betterNote}`) + (factAdvice ? ` ${factAdvice}` : '');

    return {
      text: byClass[classification] ? byClass[classification].split('.')[0] + '.' : `You played ${san}.`,
      rationale,
      enemyPlan: isCheck ? `The opponent must respond to the check immediately.` : `Expect the opponent to look for active counterplay.`,
      warning: factWarning || (isCapture ? `Make sure your capturing piece is actually safe from recapture.` : `Keep an eye on king safety and any long-range pins.`)
    };
  }

  getCacheKey(moveResult, game) {
    return `${game.fen()}_${moveResult.san || ''}`;
  }

  getCached(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > this.cacheTTL) {
      this.cache.delete(key);
      return null;
    }
    return entry.data;
  }

  setCached(key, data) {
    this.cache.set(key, { data, timestamp: Date.now() });
    if (this.cache.size > 100) {
      const firstKey = this.cache.keys().next().value;
      this.cache.delete(firstKey);
    }
  }
}
