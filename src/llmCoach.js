/**
 * Engine Coach Module (No LLM)
 * ------------------------------------------------------------------
 * Generates structured, 100% deterministic coaching commentary and tips
 * using raw game state facts and Stockfish evaluation metrics.
 */

const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export class LLMCoach {
  constructor() {
    // Keep constructor signatures intact for app backwards compatibility
    this.cache = new Map();
  }

  isReady() {
    return true; // Always ready since it evaluates instantly client-side
  }

  /**
   * Generates localized text tips directly from Stockfish outputs.
   * @param {object} moveResult - { san, piece, isCapture, isCheck, isCheckmate, isBook, openingName, classification, bestMoveSan, bestLineSan }
   * @param {import('chess.js').Chess} game
   * @param {object} facts - output of FactsEngine.analyze(game)
   */
  async getDeepExplanation(moveResult, game, facts) {
    const san = moveResult.san || '...';
    const classification = moveResult.classification?.toLowerCase() || 'good';
    const isBook = !!moveResult.isBook;
    const openingName = moveResult.openingName || '';
    const isCapture = !!moveResult.isCapture;
    const isCheck = !!moveResult.isCheck;
    const isCheckmate = !!moveResult.isCheckmate;
    const bestMoveSan = moveResult.bestMoveSan || '';
    const bestLineSan = moveResult.bestLineSan || '';

    let text = `You played ${san}.`;
    let rationale = `The position remains balanced. Focus on controlling the center and piece activity.`;
    let enemyPlan = `The opponent will likely look to develop pieces and seek tactical counterplay.`;
    let warning = ``;

    // 1. Gather Tactical State Facts
    const hangingOpponent = facts?.hangingPieces?.filter(h => !h.isOwnerTurn) || [];
    const hangingOwn = facts?.hangingPieces?.filter(h => h.isOwnerTurn) || [];
    
    let materialStr = '';
    if (facts && typeof facts.materialDelta === 'number' && facts.materialDelta !== 0) {
      const pawns = (Math.abs(facts.materialDelta) / 100).toFixed(1);
      materialStr = facts.materialDelta > 0 ? `White is ahead by ${pawns} pawns.` : `Black is ahead by ${pawns} pawns.`;
    }

    // 2. Build Structural Warnings
    if (hangingOwn.length > 0) {
      warning = `Be careful! Your ${hangingOwn[0].name} on ${hangingOwn[0].square} is undefended and exposed to attack.`;
    }

    // 3. Process Engine Classifications
    if (isCheckmate) {
      text = `Checkmate! ${san} delivers the game-winning blow.`;
      rationale = `The enemy king is trapped with no legal moves to escape or block the check.`;
      enemyPlan = `Game Over.`;
      warning = ``;
      return { text, rationale, enemyPlan, warning };
    }

    if (isBook && openingName) {
      text = `Book move: ${san}.`;
      rationale = `This move follows theoretical lines belonging to the ${openingName}. It maintains structural soundness.`;
      enemyPlan = `Your opponent will likely continue standard opening development inside this line.`;
      return { text, rationale, enemyPlan, warning };
    }

    switch (classification) {
      case 'brilliant':
        text = `Brilliant move! ${san} is a stellar tactical find.`;
        rationale = `This move works due to hidden tactical combinations. The engine prefers this sacrifice or sharp sequence over standard defensive options.`;
        if (bestLineSan) rationale += ` Expected continuation: ${bestLineSan}.`;
        break;

      case 'great':
        text = `Great move! ${san} is the sharpest line in this position.`;
        rationale = `You found a critical continuation that maximizes your spatial or material advantage over alternative options.`;
        break;

      case 'best':
        text = `Best move. ${san} matches the engine's top choice perfectly.`;
        rationale = `This move optimizes your position accurately.`;
        if (isCapture) rationale += ` You accurately captured material to progress your position.`;
        if (isCheck) rationale += ` Forcing a check here disrupts the opponent's immediate plans.`;
        break;

      case 'excellent':
      case 'good':
        text = `${san} is a solid, playable choice.`;
        rationale = `This move maintains the integrity of your position without conceding significant tactical leverage.`;
        if (bestMoveSan && bestMoveSan !== san) {
          rationale += ` However, Stockfish noted a slightly sharper alternative with ${bestMoveSan}.`;
        }
        break;

      case 'inaccuracy':
        text = `${san} is an inaccuracy.`;
        rationale = `While not entirely fatal, this move gives away the initiative. The engine highly preferred playing ${bestMoveSan} instead.`;
        if (bestLineSan) enemyPlan = `The opponent should reply with lines around ${bestLineSan} to apply pressure.`;
        break;

      case 'mistake':
        text = `${san} is a mistake.`;
        rationale = `This move voluntarily weakens your tactical positioning. Stockfish recommends ${bestMoveSan} to maintain optimal counterplay.`;
        if (hangingOpponent.length > 0) {
          rationale += ` You missed an active target: the opponent's ${hangingOpponent[0].name} on ${hangingOpponent[0].square} is currently hanging.`;
        }
        break;

      case 'blunder':
        text = `Blunder! ${san} drops major tactical control.`;
        rationale = `This move severely compromises your position. You should have played ${bestMoveSan} to stay secure.`;
        if (bestLineSan) enemyPlan = `Your opponent's best response sequence is: ${bestLineSan}. Expect them to exploit this pattern immediately.`;
        break;
    }

    // 4. Inject Material Updates into the Plan if applicable
    if (materialStr) {
      enemyPlan += ` ${materialStr}`;
    }

    return { text, rationale, enemyPlan, warning };
  }
}
