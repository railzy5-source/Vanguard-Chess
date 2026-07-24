/**
 * Advanced Engine Coach Module (No LLM)
 * ------------------------------------------------------------------
 * Generates granular, multi-layered tactical breakdown commentary
 * purely by calculating differentials in position data and move lines.
 */

const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export class LLMCoach {
  constructor() {
    this.cache = new Map();
  }

  isReady() { return true; }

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

    // Initialize clean structural response
    let text = `You played ${san}.`;
    let rationale = '';
    let enemyPlan = '';
    let warning = '';

    // 1. Structural Fact Gathering & Parsing
    const hangingOpponent = facts?.hangingPieces?.filter(h => !h.isOwnerTurn) || [];
    const hangingOwn = facts?.hangingPieces?.filter(h => h.isOwnerTurn) || [];
    
    // Safety thresholds
    const isKingInCheck = game.inCheck();
    const isForcingLine = bestLineSan.split(' ').length > 2;

    // Material Delta Parsing
    let materialChangeText = '';
    if (facts && typeof facts.materialDelta === 'number') {
      const currentDelta = facts.materialDelta / 100;
      if (currentDelta !== 0) {
        materialChangeText = currentDelta > 0 
          ? `White holds a distinct +${Math.abs(currentDelta).toFixed(1)} pawn material edge.` 
          : `Black captures control with a -${Math.abs(currentDelta).toFixed(1)} pawn material advantage.`;
      }
    }

    // 2. Generate Deep Tactical Rationale Base
    if (isCheckmate) {
      return {
        text: `Checkmate! ${san} brings an immediate end to the game.`,
        rationale: `The execution of ${san} places the opposing King into inescapable check. No legal block, capture, or flight square exists. Tactically complete victory.`,
        enemyPlan: `Game over. Maximum tactical objective achieved.`,
        warning: ``
      };
    }

    if (isBook && openingName) {
      return {
        text: `Book Line: ${san}.`,
        rationale: `This moves within known master-level theory for the '${openingName}'. It focuses on fundamental principles: establishing central space, piece activity, and king safety before tactical operations begin.`,
        enemyPlan: `Expect your opponent to continue standard structural development native to the '${openingName}'.`,
        warning: ``
      };
    }

    // 3. Granular Classification-Specific Breakdown Logic
    const recMoveText = bestMoveSan ? `The optimal tactical continuation was ${bestMoveSan}` : `A superior piece allocation was available`;

    switch (classification) {
      case 'brilliant':
        text = `Brilliant find! ${san} alters the structural equilibrium.`;
        rationale = `This is a high-level tactical choice. It intentionally accepts short-term positional compromises or material sacrifices because the deep tactical calculations yield winning compensation.`;
        if (bestLineSan) rationale += ` Stockfish calculates the critical forcing line as: ${bestLineSan}.`;
        break;

      case 'great':
        text = `Great move! ${san} applies severe pressure.`;
        rationale = `You found the single highest-impact move in this specific configuration. This heavily limits your opponent's active defensive resources and steers the board into a highly favorable transition.`;
        break;

      case 'best':
        text = `Best Move! ${san} completely satisfies the tactical demands of the board.`;
        rationale = `Stockfish verifies this move keeps maximum precision. It actively targets weaknesses while maintaining structural stability.`;
        if (isCapture) rationale += ` Executing this capture neutralizes an active piece and shifts material metrics.`;
        if (isCheck) rationale += ` Delivering this check restricts the enemy King's movement options and stalls their offensive timing.`;
        break;

      case 'excellent':
      case 'good':
        text = `${san} is strategically sound.`;
        rationale = `A highly playable choice that maintains safety. It does not introduce any severe structural liabilities or allow dangerous tactical counterattacks.`;
        if (bestMoveSan && bestMoveSan !== san) {
          rationale += ` Note that ${bestMoveSan} offered a slightly sharper way to seize space or initiative.`;
        }
        break;

      case 'inaccuracy':
        text = `${san} is a structural inaccuracy.`;
        rationale = `While it doesn't lose pieces immediately, it surrenders key positional tempo. Instead of squeezing the position, ${recMoveText}. This allowed the opponent breathing room to regroup.`;
        break;

      case 'mistake':
        text = `${san} is a tactical mistake.`;
        rationale = `This move miscalculates the active threats on the board, causing a severe drop in positional valuation. ${recMoveText}.`;
        if (hangingOpponent.length > 0) {
          const targetOpp = hangingOpponent[0];
          rationale += ` Crucially, you missed an immediate tactical gift: the opponent's ${targetOpp.name || 'piece'} on ${targetOpp.square || 'square'} was completely undefended and hanging.`;
        }
        break;

      case 'blunder':
        text = `Blunder! ${san} creates immediate tactical exposure.`;
        rationale = `This move overlooks a forcing tactical sequence or miscalculates piece safety entirely. It severely damages your overall positioning. ${recMoveText} was mandatory to shield your position.`;
        break;
    }

    // 4. Construct Deeper "Opponent Intention" (Enemy Plan)
    if (classification === 'blunder' || classification === 'mistake') {
      if (bestLineSan) {
        enemyPlan = `Opponent's Exploitation Sequence: Your opponent will look to immediately launch the forcing line: "${bestLineSan}". This sequence leverages your newly created tactical vulnerabilities.`;
      } else {
        enemyPlan = `The opponent will attempt to seize the initiative by exploiting the coordinate weaknesses left behind by your last piece move.`;
      }
    } else {
      // For good/best moves
      if (isCheck) {
        enemyPlan = `Forced Defense: The opponent is restricted to escaping the check, meaning their next move is purely reactive and delays their own offensive plans.`;
      } else if (bestLineSan) {
        enemyPlan = `The engine expects the board to unfold along this tactical chain: ${bestLineSan.split(' ').slice(0, 3).join(' ')}...`;
      } else {
        enemyPlan = `The opponent will likely try to stabilize their development, challenge open lines, or create a counter-attacking target.`;
      }
    }

    if (materialChangeText) {
      enemyPlan += ` | Position Status: ${materialChangeText}`;
    }

    // 5. Construct Deeper "What to watch out for" (Warnings)
    let warningTriggers = [];
    if (hangingOwn.length > 0) {
      const targetOwn = hangingOwn[0];
      warningTriggers.push(`Tactical Hazard: Your ${targetOwn.name || 'piece'} on ${targetOwn.square || 'square'} is loose (undefended) and can be targeted immediately.`);
    }
    if (isKingInCheck) {
      warningTriggers.push(`King Vulnerability: Your King is currently under direct assault. Defensive or evasive maneuvers must take priority.`);
    }
    if ((classification === 'blunder' || classification === 'mistake') && isForcingLine) {
      warningTriggers.push(`Forcing Combinations: The engine sees highly calculation-heavy lines ahead. Double-check your piece captures and defense arrays carefully over the next few moves.`);
    }

    warning = warningTriggers.length > 0 ? warningTriggers.join(' ') : `Position is secure. No immediate undefended pieces or tactical threats detected in your camp.`;

    return { text, rationale, enemyPlan, warning };
  }
}
