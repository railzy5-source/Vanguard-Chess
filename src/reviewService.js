/**
 * ReviewService — post-game accuracy and worst/best move extraction.
 * Keeps report logic out of the main orchestrator.
 */

export const ReviewService = {
  /**
   * @param {Array} moveHistory
   * @param {'w'|'b'} playerColorChar
   * @param {number[]} playerAccuracyScores
   */
  buildReport(moveHistory, playerColorChar, playerAccuracyScores = []) {
    const playerMoves = (moveHistory || []).filter((m) => m.color === playerColorChar);
    const avgAcc =
      playerAccuracyScores.length > 0
        ? Math.round(
            playerAccuracyScores.reduce((a, b) => a + b, 0) / playerAccuracyScores.length
          )
        : null;

    const classCounts = {
      Brilliant: 0,
      'Best Move': 0,
      Excellent: 0,
      Good: 0,
      Book: 0,
      Inaccuracy: 0,
      Mistake: 0,
      Blunder: 0
    };
    playerMoves.forEach((m) => {
      const c = m.classification || 'Good';
      if (classCounts[c] !== undefined) classCounts[c]++;
      else classCounts.Good++;
    });

    const severity = { Blunder: 4, Mistake: 3, Inaccuracy: 2 };
    const worst = playerMoves
      .filter((m) => severity[m.classification])
      .sort((a, b) => (severity[b.classification] || 0) - (severity[a.classification] || 0))
      .slice(0, 5);

    const best = playerMoves
      .filter((m) => ['Brilliant', 'Best Move', 'Excellent'].includes(m.classification))
      .slice(0, 5);

    return { playerMoves, avgAcc, classCounts, worst, best };
  },

  /**
   * Collect puzzle-worthy errors from a finished or imported game.
   */
  collectErrorPuzzles(moveHistory, orientation = 'white') {
    const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const out = [];
    for (let i = 0; i < moveHistory.length; i++) {
      const m = moveHistory[i];
      if (!['Mistake', 'Blunder'].includes(m.classification)) continue;
      if (!m.bestMoveSan && !m.uci) continue;
      const fenBefore = i === 0 ? START : moveHistory[i - 1]?.fen || START;
      // bestUci may not be stored; caller should resolve via engine if needed
      out.push({
        fen: fenBefore,
        bestMoveSan: m.bestMoveSan || '',
        bestUci: '', // filled by app if available
        playedSan: m.san,
        classification: m.classification,
        orientation,
        principle: ''
      });
    }
    return out;
  }
};
