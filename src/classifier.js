/**
 * Objective Move Classifier Engine
 * Evaluates move quality using centipawn loss against the best engine move.
 * Opening book awareness prevents false "mistake" classifications.
 * Thresholds optionally scale with player Elo so a 90 cp loss is not treated
 * the same for a 1100 as for a 2100.
 */

export class MoveClassifier {
  /**
   * Base thresholds in centipawns (Master / high-skill baseline).
   * Lower-rated players get slightly more generous bands.
   */
  static BASE = {
    excellent: 20,
    good: 50,
    inaccuracy: 120,
    mistake: 250
  };

  /**
   * Scale factor for lower Elo: thresholds are multiplied so that weaker
   * players are not constantly labelled as making "Mistakes".
   */
  static scaleForElo(playerElo = 1500) {
    if (playerElo >= 2000) return 1.0;
    if (playerElo >= 1600) return 1.15;
    if (playerElo >= 1200) return 1.35;
    return 1.55; // beginners
  }

  /**
   * Classifies a move using objective centipawn loss against the best engine move.
   *
   * @param {Object} params
   * @param {string} params.playedUci - UCI of played move
   * @param {string} params.bestUci - UCI of top Stockfish move
   * @param {number} params.evalBefore - Eval before move (cp, side-to-move POV)
   * @param {number} params.evalAfter - Eval after move (cp, same side-to-move POV)
   * @param {boolean} [params.isSacrifice=false]
   * @param {boolean} [params.isBook=false]
   * @param {string} [params.openingName]
   * @param {number} [params.playerElo=1500]
   * @returns {Object} { classification, cpLoss, badge, icon, color, openingName? }
   */
  static classifyMove({
    playedUci,
    bestUci,
    evalBefore = 0,
    evalAfter = 0,
    isSacrifice = false,
    isBook = false,
    openingName = '',
    playerElo = 1500
  }) {
    // Book moves always override — principled opening theory is never a "mistake"
    if (isBook) {
      return {
        classification: 'Book',
        cpLoss: 0,
        badge: '📖 Book Move',
        icon: '📖',
        color: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
        openingName: openingName || 'Book Theory'
      };
    }

    const isExactBest =
      playedUci &&
      bestUci &&
      (playedUci === bestUci || playedUci.slice(0, 4) === bestUci.slice(0, 4));

    let cpLoss = Math.max(0, (evalBefore || 0) - (evalAfter || 0));
    if (isExactBest) cpLoss = 0;

    const scale = this.scaleForElo(playerElo);
    const T = {
      excellent: Math.round(this.BASE.excellent * scale),
      good: Math.round(this.BASE.good * scale),
      inaccuracy: Math.round(this.BASE.inaccuracy * scale),
      mistake: Math.round(this.BASE.mistake * scale)
    };

    // Brilliant: genuine material sacrifice that still holds (or improves) the evaluation
    if (isSacrifice && cpLoss <= 30 && evalAfter >= -80) {
      return {
        classification: 'Brilliant',
        cpLoss,
        badge: 'Brilliant!!',
        icon: '!!',
        color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30'
      };
    }

    if (cpLoss === 0 || isExactBest) {
      return {
        classification: 'Best Move',
        cpLoss: 0,
        badge: 'Best Move',
        icon: '★',
        color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
      };
    }

    if (cpLoss <= T.excellent) {
      return {
        classification: 'Excellent',
        cpLoss,
        badge: 'Excellent',
        icon: '✓',
        color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
      };
    }

    if (cpLoss <= T.good) {
      return {
        classification: 'Good',
        cpLoss,
        badge: 'Good Move',
        icon: '👍',
        color: 'text-blue-400 bg-blue-500/10 border-blue-500/20'
      };
    }

    if (cpLoss <= T.inaccuracy) {
      return {
        classification: 'Inaccuracy',
        cpLoss,
        badge: 'Inaccuracy',
        icon: '?!',
        color: 'text-amber-400 bg-amber-500/10 border-amber-500/30'
      };
    }

    if (cpLoss <= T.mistake) {
      return {
        classification: 'Mistake',
        cpLoss,
        badge: 'Mistake',
        icon: '?',
        color: 'text-orange-400 bg-orange-500/10 border-orange-500/30'
      };
    }

    return {
      classification: 'Blunder',
      cpLoss,
      badge: 'Blunder',
      icon: '??',
      color: 'text-red-400 bg-red-500/10 border-red-500/30'
    };
  }
}
