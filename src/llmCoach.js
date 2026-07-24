/**
 * LLM Coach Module - DeepSeek API Integration
 * Uses your DeepSeek API key for deep chess explanations
 * Falls back to heuristic if API is unavailable
 */

export class LLMCoach {
  constructor() {
    this.apiType = 'deepseek';
    this.apiKey = null;
    this.enabled = false;
    this.cache = new Map();
    this.cacheTTL = 24 * 60 * 60 * 1000; // 24 hours
    
    // Rate limiting
    this.lastRequestTime = 0;
    this.minRequestInterval = 2000; // 2 seconds between requests
    this.failureCount = 0;
    this.maxFailures = 3;
    this.isRateLimited = false;
    this.rateLimitResetTime = 0;
    
    this.loadApiKey();
  }

  loadApiKey() {
    // Check localStorage for API key
    try {
      const saved = localStorage.getItem('hikari_llm_config');
      if (saved) {
        const config = JSON.parse(saved);
        if (config.apiKey && config.apiKey.length > 10) {
          this.apiKey = config.apiKey;
          this.apiType = config.apiType || 'deepseek';
          this.enabled = true;
          console.log(`✅ LLM Coach: ${this.apiType} API key loaded from localStorage`);
          return;
        }
      }
    } catch (e) {
      console.warn('Could not load LLM config:', e);
    }

    // Check for hardcoded key (for testing)
    const hardcodedKey = 'sk-a4f5ff463311453ea09ed5d0ebb7fe51';
    if (hardcodedKey && hardcodedKey.length > 10 && hardcodedKey.startsWith('sk-')) {
      this.apiKey = hardcodedKey;
      this.apiType = 'deepseek';
      this.enabled = true;
      console.log('✅ LLM Coach: DeepSeek API key loaded from code');
      // Save it to localStorage for future use
      localStorage.setItem('hikari_llm_config', JSON.stringify({ 
        apiType: 'deepseek', 
        apiKey: hardcodedKey 
      }));
      return;
    }

    this.enabled = false;
    console.log('ℹ️ LLM Coach: No API key found. Using heuristic coach only.');
  }

  /**
   * Store API key (called from settings UI)
   */
  setApiKey(apiType, apiKey) {
    this.apiType = apiType || 'deepseek';
    this.apiKey = apiKey;
    this.enabled = true;
    this.failureCount = 0;
    this.isRateLimited = false;
    localStorage.setItem('hikari_llm_config', JSON.stringify({ apiType: this.apiType, apiKey }));
    console.log(`✅ LLM Coach: ${this.apiType} API key saved to localStorage`);
  }

  /**
   * Clear API key
   */
  clearApiKey() {
    this.apiKey = null;
    this.enabled = false;
    this.failureCount = 0;
    this.isRateLimited = false;
    localStorage.removeItem('hikari_llm_config');
    console.log('ℹ️ LLM Coach: API key cleared, using heuristic coach');
  }

  /**
   * Generate a deep coaching explanation for a move
   */
  async getDeepExplanation(moveResult, game, facts) {
    // Skip if disabled or too many failures
    if (!this.enabled || !this.apiKey || this.failureCount >= this.maxFailures) {
      return this.getFallbackExplanation(moveResult, game, facts);
    }

    // Skip if rate limited
    if (this.isRateLimited) {
      const now = Date.now();
      if (now < this.rateLimitResetTime) {
        return this.getFallbackExplanation(moveResult, game, facts);
      } else {
        this.isRateLimited = false;
      }
    }

    const cacheKey = this.getCacheKey(moveResult, game);
    const cached = this.getCached(cacheKey);
    if (cached) return cached;

    // Rate limit
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    if (timeSinceLastRequest < this.minRequestInterval) {
      const waitTime = this.minRequestInterval - timeSinceLastRequest;
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }

    try {
      const prompt = this.buildPrompt(moveResult, game, facts);
      let response;

      if (this.apiType === 'deepseek') {
        response = await this.callDeepSeek(prompt);
      } else {
        return this.getFallbackExplanation(moveResult, game, facts);
      }

      const explanation = this.parseResponse(response);
      this.setCached(cacheKey, explanation);
      
      this.failureCount = 0;
      this.lastRequestTime = Date.now();
      
      return explanation;
    } catch (error) {
      this.failureCount++;
      this.lastRequestTime = Date.now();
      console.warn(`LLM request failed (${this.failureCount}/${this.maxFailures}):`, error.message);
      return this.getFallbackExplanation(moveResult, game, facts);
    }
  }

  buildPrompt(moveResult, game, facts) {
    const san = moveResult.san || '...';
    const classification = moveResult.classification || 'Good';
    const isBook = moveResult.isBook || false;
    const openingName = moveResult.openingName || '';
    const fen = game.fen();
    const turn = game.turn() === 'w' ? 'White' : 'Black';
    const piece = moveResult.piece || 'p';
    const isCapture = moveResult.isCapture || false;
    const isCheck = moveResult.isCheck || false;
    const isCheckmate = moveResult.isCheckmate || false;

    const pieceNames = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
    const pieceName = pieceNames[piece] || 'piece';

    let factsSection = '';
    if (facts) {
      const hanging = facts.hangingPieces || [];
      const forks = facts.forks || [];
      const inCheck = facts.inCheck ? 'The king is in check.' : '';
      const isCheckmate = facts.isCheckmate ? 'This is checkmate!' : '';

      factsSection = `
Position facts:
- ${inCheck}
- ${isCheckmate}
- Hanging pieces: ${hanging.length > 0 ? hanging.map(h => `${h.name} on ${h.square}`).join(', ') : 'None'}
- Forks: ${forks.length > 0 ? forks.length : 'None'}
- Material balance: ${facts.materialDelta > 0 ? `White is up ${facts.materialDelta/100} pawns` : facts.materialDelta < 0 ? `Black is up ${-facts.materialDelta/100} pawns` : 'Equal'}`;
    }

    const bookSection = isBook ? `This move is from the ${openingName}. It's a principled, well-established opening line.` : '';
    const captureSection = isCapture ? `This move captures an enemy ${pieceName}.` : '';
    const checkSection = isCheck ? `This move gives check!` : '';
    const checkmateSection = isCheckmate ? `This is CHECKMATE!` : '';

    return `You are Coach Naomi, a supportive, witty, and deeply insightful grandmaster chess coach.

The player just played ${san} (${turn} to move, moving a ${pieceName}).
${bookSection}
${captureSection}
${checkSection}
${checkmateSection}
Move classification: ${classification}
FEN: ${fen}
${factsSection}

Provide a 2-paragraph coaching response:
1. Explain WHY this move is ${classification} in simple, human terms
2. Give one specific, actionable tip for the next move

Keep it under 150 words. Be warm and supportive. Use the position facts to give specific advice.

Response:`;
  }

  async callDeepSeek(prompt) {
    const url = 'https://api.deepseek.com/v1/chat/completions';
    
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: [
          { role: 'system', content: 'You are Coach Naomi, a supportive, witty grandmaster chess coach. Keep responses under 150 words.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.7,
        max_tokens: 250
      })
    });

    if (!response.ok) {
      const error = await response.text();
      if (response.status === 401) {
        throw new Error('Invalid API key. Please check your DeepSeek API key.');
      }
      if (response.status === 429) {
        throw new Error('QUOTA_EXCEEDED');
      }
      throw new Error(`DeepSeek API error: ${response.status} - ${error}`);
    }

    const data = await response.json();
    return data.choices?.[0]?.message?.content || '';
  }

  parseResponse(response) {
    const paragraphs = response.split(/\n\s*\n/).filter(p => p.trim().length > 0);
    
    return {
      text: paragraphs.join(' ') || response,
      rationale: paragraphs[0] || '',
      enemyPlan: paragraphs[1] || '',
      warning: paragraphs[2] || ''
    };
  }

  getFallbackExplanation(moveResult, game, facts) {
    const san = moveResult.san || '...';
    const classification = moveResult.classification || 'Good';
    const isBook = moveResult.isBook || false;
    const openingName = moveResult.openingName || '';
    const isCapture = moveResult.isCapture || false;
    const isCheck = moveResult.isCheck || false;
    const isCheckmate = moveResult.isCheckmate || false;

    // Checkmate
    if (isCheckmate) {
      return {
        text: `🔥 ${isCheckmate ? 'CHECKMATE! ' : ''}${san} finishes the game!`,
        rationale: `You found the decisive blow! The enemy king has no escape squares and no way to block or capture the checking piece.`,
        enemyPlan: `The opponent had no defensive resources left.`,
        warning: `Celebrate this win!`
      };
    }

    // Book move
    if (isBook && openingName) {
      return {
        text: `📖 Excellent opening choice! Playing the ${openingName}.`,
        rationale: `This is a principled, well-established opening that focuses on harmonious development, central control, and safe king placement.`,
        enemyPlan: `Your opponent will likely try to challenge your center with pawn breaks.`,
        warning: `Keep your pieces coordinated and don't overextend.`
      };
    }

    // Check
    if (isCheck) {
      return {
        text: `⚡ Check! ${san} puts pressure on the enemy king.`,
        rationale: `You've forced a response from your opponent, gaining initiative. They must now spend a tempo dealing with the check.`,
        enemyPlan: `The opponent will try to get out of check while maintaining their position.`,
        warning: `Look for follow-up tactics after they respond.`
      };
    }

    // Capture
    if (isCapture) {
      return {
        text: `🎯 ${san} captures an enemy piece!`,
        rationale: `You've won material and removed an active enemy piece from the board. This changes the material balance in your favor.`,
        enemyPlan: `Your opponent will look to recapture or find compensation.`,
        warning: `Check if your capturing piece is safe from recapture.`
      };
    }

    // Use facts for position-specific advice
    let factAdvice = '';
    let factWarning = '';
    if (facts) {
      const hangingOpponent = facts.hangingPieces?.filter(h => !h.isOwnerTurn) || [];
      const hangingCurrent = facts.hangingPieces?.filter(h => h.isOwnerTurn) || [];
      const forks = facts.forks || [];

      if (hangingOpponent.length > 0) {
        const h = hangingOpponent[0];
        factAdvice = `💡 The opponent's ${h.name} on ${h.square} is hanging!`;
        factWarning = `Don't get distracted — secure the hanging piece.`;
      } else if (hangingCurrent.length > 0) {
        const h = hangingCurrent[0];
        factWarning = `⚠️ Your ${h.name} on ${h.square} is undefended!`;
        factAdvice = `Look for ways to defend your ${h.name}.`;
      }

      if (forks.length > 0 && !factAdvice) {
        factAdvice = `⚡ You have a tactical fork available!`;
      }
    }

    const messages = {
      'Brilliant': {
        text: `✨ Brilliant! ${san} is a master-class tactical stroke!`,
        rationale: `You found a winning idea that most players would miss. This move demonstrates exceptional tactical vision.`,
        enemyPlan: `Your opponent is now under severe pressure.`,
        warning: factWarning || `Keep calculating — don't let up!`
      },
      'Best Move': {
        text: `🎯 Excellent! ${san} is the engine's top choice.`,
        rationale: `This move maintains optimal piece activity and keeps the initiative firmly in your hands.`,
        enemyPlan: `Your opponent must respond carefully now.`,
        warning: factWarning || `Stay focused — one loose move could hand the advantage back.`
      },
      'Excellent': {
        text: `👍 ${san} is a very strong move.`,
        rationale: `This improves your position significantly, coordinating your pieces and controlling key squares.`,
        enemyPlan: `Your opponent will need to consolidate.`,
        warning: factWarning || `Look for ways to increase the pressure.`
      },
      'Good': {
        text: `Good move with ${san}.`,
        rationale: `This is a sound, reasonable move that maintains your position.`,
        enemyPlan: `Your opponent has a chance to equalize.`,
        warning: factWarning || `Try to find more active moves next time.`
      },
      'Inaccuracy': {
        text: `⚠️ ${san} is slightly imprecise.`,
        rationale: `This move lets go of some of your advantage. A more active option was available.`,
        enemyPlan: `Your opponent can now equalize.`,
        warning: factWarning || `Look for moves that create concrete threats.`
      },
      'Mistake': {
        text: `❓ ${san} is a mistake.`,
        rationale: `You've given away some of your advantage. This move overlooks a tactical resource.`,
        enemyPlan: `Your opponent now has a clear path to improve.`,
        warning: factWarning || `Take extra time on your next move.`
      },
      'Blunder': {
        text: `💀 ${san} is a blunder!`,
        rationale: `This move drops material or allows a decisive tactical strike. Take a breath and look for the best defense.`,
        enemyPlan: `Your opponent has a winning advantage now.`,
        warning: `Stay calm — look for the best defensive resource and fight on!`
      }
    };

    const msg = messages[classification] || {
      text: `${san} — keep playing your game.`,
      rationale: `Stay focused on fundamental principles: development, center control, and king safety.`,
      enemyPlan: `Your opponent will try to create complications.`,
      warning: factWarning || `Take your time and calculate each move carefully.`
    };

    // Add fact advice if available
    if (factAdvice && !msg.rationale.includes(factAdvice)) {
      msg.rationale = factAdvice + ' ' + msg.rationale;
    }

    return msg;
  }

  getCacheKey(moveResult, game) {
    const fen = game.fen();
    const san = moveResult.san || '';
    return `${fen}_${san}`;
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

  isReady() {
    return this.enabled && this.apiKey !== null && this.apiKey.length > 10;
  }
}
