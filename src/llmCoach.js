/**
 * Advanced Engine Coach Module
 * ------------------------------------------------------------------
 * Generates granular, multi-layered tactical breakdown commentary.
 * Communicates with our server-side API proxy to call Gemini securely,
 * and falls back to a highly detailed, chess-literate heuristic engine.
 */

const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export class LLMCoach {
  constructor() {
    this.cache = new Map();
    this.apiKey = localStorage.getItem('vanguard_coach_api_key') || '';
    this.provider = 'gemini';
    this.serverConfigured = false;
    this.checkServerStatus();
  }

  async checkServerStatus() {
    try {
      const res = await fetch('/api/gemini/status');
      const data = await res.json();
      this.serverConfigured = !!data.configured;
    } catch (e) {
      this.serverConfigured = false;
    }
  }

  setApiKey(provider, key) {
    this.provider = provider || 'gemini';
    this.apiKey = key;
    localStorage.setItem('vanguard_coach_api_key', key);
    this.checkServerStatus();
  }

  clearApiKey() {
    this.apiKey = '';
    localStorage.removeItem('vanguard_coach_api_key');
    this.checkServerStatus();
  }

  isReady() {
    // We are always ready to make requests, and fallback gracefully if neither is available
    return true;
  }

  async getDeepExplanation(moveResult, game, facts) {
    const san = moveResult.san || '...';
    const classification = moveResult.classification?.toLowerCase() || 'good';

    // Cache key to avoid redundant API queries
    const cacheKey = `${game.fen()}_${san}_${classification}`;
    if (this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey);
    }

    // Direct check: if Coach Mode is set to 'heuristic', skip all network/LLM requests completely
    const coachMode = window.app?.settings?.coachMode || 'heuristic';
    if (coachMode === 'heuristic') {
      const explanation = this.generateHeuristicExplanation(moveResult, game, facts);
      this.cache.set(cacheKey, explanation);
      return explanation;
    }

    let explanation = null;

    // 1. Try server-side proxy
    try {
      const response = await fetch('/api/gemini/explain', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          moveResult,
          gameFen: game.fen(),
          facts,
          customApiKey: this.apiKey || null
        })
      });

      if (response.ok) {
        const parsed = await response.json();
        if (parsed && parsed.text) {
          explanation = parsed;
        }
      }
    } catch (err) {
      console.warn('Server-side Gemini proxy unavailable. Trying direct client-side call if key exists...', err);
    }

    // 2. Fallback to direct client-side API call if server is not available and user provided a key
    if (!explanation && this.apiKey) {
      try {
        const san = moveResult.san || '...';
        const classification = moveResult.classification?.toLowerCase() || 'good';
        const isBook = !!moveResult.isBook;
        const openingName = moveResult.openingName || '';
        const isCapture = !!moveResult.isCapture;
        const isCheck = !!moveResult.isCheck;
        const isCheckmate = !!moveResult.isCheckmate;
        const bestMoveSan = moveResult.bestMoveSan || '';
        const bestLineSan = moveResult.bestLineSan || '';

        const prompt = `
You are Coach Naomi, an expert Chess Grandmaster and clear, supportive instructor.
Explain this chess move in detail.

Board Position details:
- Current FEN: ${game.fen()}
- Player's Move: ${san}
- Move Quality: ${classification.toUpperCase()}
- Is it an Opening Book move? ${isBook ? 'Yes, ' + openingName : 'No'}
- Does it capture? ${isCapture}
- Does it check? ${isCheck}
- Does it checkmate? ${isCheckmate}
- Stockfish Recommended Move: ${bestMoveSan || 'None'}
- Stockfish Recommended continuation line: ${bestLineSan || 'None'}

Position facts analyzed by the chess engine:
- Material Delta: ${facts && typeof facts.materialDelta === 'number' ? facts.materialDelta / 100 : 0} pawns.
- Hanging Own Pieces (vulnerable user pieces under threat): ${facts?.hangingPieces?.filter(h => h.isOwnerTurn).map(h => `${h.name} on ${h.square}`).join(', ') || 'None'}
- Hanging Opponent Pieces: ${facts?.hangingPieces?.filter(h => !h.isOwnerTurn).map(h => `${h.name} on ${h.square}`).join(', ') || 'None'}
- Center Control: White attacks ${facts?.centerControl?.white || 0} center squares, Black attacks ${facts?.centerControl?.black || 0} center squares.

Return a JSON object with this exact structure:
{
  "text": "Short summary of the move, e.g. 'Opening Theory: 10.d4 played in the Breyer Variation.' or 'A mistake with hxg4...'",
  "beginnerInsight": "A clear, encouraging, and supportive explanation (2-3 sentences) suited for beginners (1000- rating). Focus on basic tactics, piece safety, central control, development, king safety, and immediate concrete ideas.",
  "advancedInsight": "A deep, positional, and high-level explanation (2-3 sentences) suited for intermediate/advanced players (1500+ rating). Focus on pawn structure, long-term plans, prophylaxis, imbalances, piece activity, or subtle positional concepts.",
  "enemyPlan": "Clear explanation of the opponent's threats, intentions, and ideas. How can they try to exploit loose pieces or construct counter-attacks?",
  "warning": "What tactical hazards to watch out for over the next few moves (e.g., pins, forks, discovered attacks, loose pieces, or king safety threats)."
}
`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${this.apiKey}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            contents: [{
              parts: [{ text: prompt }]
            }],
            generationConfig: {
              responseMimeType: "application/json"
            }
          })
        });

        if (response.ok) {
          const resData = await response.json();
          const textResponse = resData?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (textResponse) {
            const parsed = JSON.parse(textResponse.trim());
            if (parsed && parsed.text) {
              explanation = parsed;
            }
          }
        }
      } catch (err) {
        console.warn('Direct client-side Gemini API call failed, falling back to heuristic engine:', err);
      }
    }

    // 3. Fallback to highly detailed heuristic engine
    if (!explanation) {
      explanation = this.generateHeuristicExplanation(moveResult, game, facts);
    }

    if (explanation) {
      explanation.text = explanation.text || `Move ${san} played.`;
      explanation.rationale = explanation.rationale || explanation.text;
      explanation.beginnerInsight = explanation.beginnerInsight || '';
      explanation.advancedInsight = explanation.advancedInsight || '';
      explanation.enemyPlan = explanation.enemyPlan || 'No immediate opponent threats or plans detected.';
      explanation.warning = explanation.warning || 'No critical hazards detected. Maintain active pieces.';
    }

    this.cache.set(cacheKey, explanation);
    return explanation;
  }

  generateHeuristicExplanation(moveResult, game, facts) {
    const san = moveResult.san || '...';
    const piece = moveResult.piece || 'p';
    const classification = moveResult.classification?.toLowerCase() || 'good';
    const isBook = !!moveResult.isBook;
    const openingName = moveResult.openingName || '';
    const isCapture = !!moveResult.isCapture;
    const isCheck = !!moveResult.isCheck;
    const isCheckmate = !!moveResult.isCheckmate;
    const bestMoveSan = moveResult.bestMoveSan || '';
    const bestLineSan = moveResult.bestLineSan || '';

    const hangingOpponent = facts?.hangingPieces?.filter(h => !h.isOwnerTurn) || [];
    const hangingOwn = facts?.hangingPieces?.filter(h => h.isOwnerTurn) || [];
    const isKingInCheck = game.inCheck();

    let text = `Your move ${san} was played.`;
    let beginnerInsight = '';
    let advancedInsight = '';
    let enemyPlan = '';
    let warning = '';

    // Piece name formatting
    const pieceName = PIECE_NAMES[piece] || 'piece';

    // 1. Text & Rationale construction
    if (isCheckmate) {
      text = `Checkmate with ${san}! Absolute master-class calculation!`;
      beginnerInsight = `You delivered checkmate with ${san}! The opposing king has no escape or defense left. The game is won!`;
      advancedInsight = `The execution of ${san} seals a tactically complete mating net. Excellent calculation and exploitation of the weak squares around the enemy king.`;
    } else if (isBook && openingName) {
      text = `Opening Theory: ${san} in the ${openingName}.`;
      beginnerInsight = `Your move follows the main opening lines of the ${openingName}! This develops your pieces safely, prepares to shield your King, and claims a share of the center squares.`;
      advancedInsight = `You are maintaining structural harmony in the ${openingName}. This line targets fluid coordinate development and prepares central pawn levers to claim a spatial advantage.`;
    } else {
      // General classification rationale
      switch (classification) {
        case 'brilliant':
          text = `Brilliant find: ${san}! Master-level tactical intuition!`;
          beginnerInsight = `Amazing move! You found a brilliant tactic that wins material or secures a huge advantage. Double check your safety and keep attacking!`;
          advancedInsight = `An exceptional tactical stroke. You intentionally accepted short-term structural imbalances or sacrifices because your deep calculation yields winning dynamic compensation.`;
          break;

        case 'great':
        case 'best':
          text = `Top engine choice: ${san}!`;
          beginnerInsight = `Perfect move! ${san} is the best possible choice in this position. It coordinates your pieces and keeps your position super secure.`;
          advancedInsight = `Stockfish principal recommendation. This move maintains optimal piece activity, refines your spatial control, and successfully retains the initiative.`;
          break;

        case 'excellent':
        case 'good':
          text = `Solid choice with ${san}.`;
          beginnerInsight = `This is a good, sound move. It develops your forces, keeps your pieces defended, and keeps the position very balanced.`;
          advancedInsight = `A highly constructive positional move. It improves coordination, maintains structural equality, and safeguards key entry points.`;
          if (bestMoveSan && bestMoveSan !== san) {
            beginnerInsight += ` (Note: Playing **${bestMoveSan}** was a slightly faster way to develop your pieces).`;
            advancedInsight += ` (Slightly sharper was **${bestMoveSan}** to assert immediate central pressure).`;
          }
          break;

        case 'inaccuracy':
          text = `Inaccuracy detected on ${san}.`;
          beginnerInsight = `Your move ${san} is playable, but it is a bit slow. Next time, try to look for moves that develop your pieces faster or attack the center directly.`;
          advancedInsight = `An imprecise allocation of piece activity. While playable, this relinquishes some spatial pressure, allowing the opponent an opportunity to regroup or neutralize.`;
          if (bestMoveSan) {
            beginnerInsight += ` Try playing **${bestMoveSan}** instead to stay active.`;
            advancedInsight += ` Studying the alternative **${bestMoveSan}** reveals a sharper, more proactive line.`;
          }
          break;

        case 'mistake':
          text = `Tactical mistake with ${san}.`;
          beginnerInsight = `Oops! This move leaves some pieces vulnerable or lets the opponent start their own attack. Try to be extra careful about defending your loose pieces.`;
          advancedInsight = `A minor tactical slip that surrenders key central control or drops valuation. It grants the opponent active counterplay options and piece activity.`;
          if (bestMoveSan) {
            beginnerInsight += ` Playing **${bestMoveSan}** was much safer to protect your camp.`;
            advancedInsight += ` Prophylaxis with **${bestMoveSan}** was necessary to restrict the opponent's active plans.`;
          }
          break;

        case 'blunder':
          text = `Severe blunder on ${san}!`;
          beginnerInsight = `Oh no! This move drops valuable material or overlooks a direct check. Always scan all your pieces to make sure they are defended before moving!`;
          advancedInsight = `A severe tactical oversight that compromises your position, drops critical material, or exposes the King. The opponent now holds a direct winning advantage.`;
          if (bestMoveSan) {
            beginnerInsight += ` You needed to play **${bestMoveSan}** to defend your pieces.`;
            advancedInsight += ` Defending key squares with **${bestMoveSan}** was absolutely mandatory to survive.`;
          }
          break;

        default:
          text = `You played ${san}.`;
          beginnerInsight = `This move develops your position. Keep focusing on controlling the center and keeping your king safe.`;
          advancedInsight = `Positions the ${pieceName} to alter the coordination equilibrium. Look to implement long-term structural plans.`;
          break;
      }
    }

    // 2. Opponent Intention & Threats
    enemyPlan = `Your opponent wants to challenge your center, look for active diagonals, and find counterplay.`;
    if (hangingOwn.length > 0) {
      const h = hangingOwn[0];
      enemyPlan = `Your opponent is eyeing your undefended ${h.name} on ${h.square}! They will look to attack or capture it immediately.`;
    } else if (isKingInCheck) {
      enemyPlan = `Your King is in check, forcing you to move your king or block the check immediately.`;
    } else if (bestLineSan) {
      const lineMoves = bestLineSan.split(' ');
      if (lineMoves.length > 1) {
        enemyPlan = `The engine calculates that your opponent will try to prepare the sequence: ${lineMoves.slice(1, 4).join(' ')}.`;
      }
    }

    // 3. Warnings list
    let warningsList = [];
    if (hangingOwn.length > 0) {
      const h = hangingOwn[0];
      warningsList.push(`Warning: Your ${h.name} on ${h.square} is undefended! Make sure you protect it.`);
    }
    if (hangingOpponent.length > 0) {
      const h = hangingOpponent[0];
      warningsList.push(`Opportunity: The opponent's ${h.name} on ${h.square} is loose! You can look to target or capture it.`);
    }
    if (isKingInCheck) {
      warningsList.push(`Alert: Your King is under attack! King safety is your number one priority.`);
    }
    if (facts?.forks?.length > 0) {
      const f = facts.forks[0];
      warningsList.push(`Watch out for an enemy fork targeting your pieces from ${f.attackerSquare}.`);
    }

    if (warningsList.length === 0) {
      warningsList.push(`Keep your pieces defended, control the central files, and watch out for tactical forks or pins.`);
    }
    warning = warningsList.join(' ');

    return { text, rationale: text, beginnerInsight, advancedInsight, enemyPlan, warning };
  }
}
