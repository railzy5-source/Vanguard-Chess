/**
 * Shared move analysis helpers.
 * Used by live play classification and post-import PGN analysis.
 * Keeps Stockfish → classification pipeline in one place.
 */

import { Chess } from 'chess.js';
import { MoveClassifier } from './classifier.js';
import { FactsEngine } from './factsEngine.js';

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Detect whether a move is a material sacrifice (moved piece worth more than captured).
 */
export function isMaterialSacrifice(move) {
  if (!move || !move.captured) return false;
  const capturedVal = PIECE_VALUES[move.captured] || 0;
  const movedVal = PIECE_VALUES[move.piece] || 0;
  return capturedVal > 0 && movedVal > capturedVal + 0.5;
}

/**
 * Classify one move given the position before it and engine MultiPV candidates.
 * If the played move is missing from MultiPV, optionally analyzes fenAfter.
 *
 * @param {Object} opts
 * @param {import('./engine.js').ChessEngine} opts.engine
 * @param {string} opts.fenBefore
 * @param {Object} opts.move - chess.js verbose move (from, to, promotion, san, color, piece, captured)
 * @param {string} opts.uci
 * @param {boolean} [opts.isBook]
 * @param {string} [opts.openingName]
 * @param {number} [opts.playerElo]
 * @returns {Promise<{classification, bestMoveSan, playedScore, scoreFromWhite, cpLoss, facts}>}
 */
export async function classifySingleMove({
  engine,
  fenBefore,
  move,
  uci,
  isBook = false,
  openingName = '',
  playerElo = 1500
}) {
  let classification = 'Good';
  let bestMoveSan = '';
  let playedScore = 0;
  let scoreFromWhite = 0;
  let cpLoss = 0;

  try {
    const candidates = await engine.analyzePosition(fenBefore, 3);
    if (candidates && candidates.length > 0) {
      const bestUci = candidates[0].moveUci;
      bestMoveSan = candidates[0].san || candidates[0].moveUci || '';
      const topScore = candidates[0].score;

      const playedCand = candidates.find(
        (c) => c.moveUci === uci || c.moveUci === uci.slice(0, 4)
      );

      if (playedCand) {
        playedScore = playedCand.score;
      } else {
        // Analyze resulting position; flip POV after turn change
        const afterGame = new Chess(fenBefore);
        afterGame.move({
          from: move.from,
          to: move.to,
          promotion: move.promotion || undefined
        });
        const afterCands = await engine.analyzePosition(afterGame.fen(), 1);
        if (afterCands && afterCands.length > 0) {
          playedScore = -(afterCands[0].score || 0);
        } else {
          playedScore = topScore - 40;
        }
      }

      scoreFromWhite = move.color === 'w' ? playedScore : -playedScore;
      cpLoss = Math.max(0, topScore - playedScore);

      const result = MoveClassifier.classifyMove({
        playedUci: uci,
        bestUci,
        evalBefore: topScore,
        evalAfter: playedScore,
        isSacrifice: isMaterialSacrifice(move),
        isBook,
        openingName,
        playerElo
      });
      classification = result.classification;
    }
  } catch (err) {
    console.warn('classifySingleMove failed:', err);
  }

  let facts = null;
  try {
    const after = new Chess(fenBefore);
    after.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
    facts = FactsEngine.analyze(after);
  } catch {
    /* ignore */
  }

  if (isBook) classification = 'Book';

  return {
    classification,
    bestMoveSan,
    playedScore,
    scoreFromWhite,
    cpLoss,
    facts
  };
}

/**
 * Rebuild move history from a PGN string (no engine classification yet).
 * @param {string} pgn
 * @returns {{ moves: Array, finalFen: string }}
 */
export function parsePgnToHistory(pgn) {
  const g = new Chess();
  g.loadPgn(pgn, { strict: false });

  const historyVerbose = g.history({ verbose: true });
  if (!historyVerbose.length) {
    throw new Error('PGN has no moves');
  }

  const rebuild = new Chess();
  const moves = [];

  for (const mv of historyVerbose) {
    const played = rebuild.move({
      from: mv.from,
      to: mv.to,
      promotion: mv.promotion
    });
    if (!played) continue;

    moves.push({
      fen: rebuild.fen(),
      san: played.san,
      uci: played.from + played.to + (played.promotion || ''),
      from: played.from,
      to: played.to,
      promotion: played.promotion || undefined,
      color: played.color,
      piece: played.piece,
      captured: played.captured,
      classification: 'Good',
      bestMoveSan: '',
      score: 0,
      scoreFromWhite: 0,
      isBook: false,
      openingName: '',
      facts: null
    });
  }

  return { moves, finalFen: rebuild.fen() };
}

/**
 * Classify an entire move history in order (for PGN import).
 * Calls onProgress(i, total) after each move.
 *
 * @param {Object} opts
 * @param {import('./engine.js').ChessEngine} opts.engine
 * @param {Array} opts.moveHistory - mutated in place
 * @param {function(number, number): void} [opts.onProgress]
 * @param {number} [opts.playerElo]
 * @param {function(string): {isBook: boolean, openingName?: string}} [opts.bookChecker]
 */
export async function classifyMoveHistory({
  engine,
  moveHistory,
  onProgress,
  playerElo = 1500,
  bookChecker
}) {
  const accuracyScores = [];
  let fenBefore = START_FEN;

  for (let i = 0; i < moveHistory.length; i++) {
    const item = moveHistory[i];
    const move = {
      from: item.from,
      to: item.to,
      promotion: item.promotion,
      san: item.san,
      color: item.color,
      piece: item.piece || item.uci?.[4] || 'p',
      captured: item.captured
    };

    let isBook = false;
    let openingName = '';
    if (typeof bookChecker === 'function') {
      try {
        // Pass index so callers can check against the move prefix only
        const book = bookChecker(item.san, i, moveHistory);
        if (book?.isBook) {
          isBook = true;
          openingName = book.openingName || '';
        }
      } catch {
        /* ignore */
      }
    }

    const result = await classifySingleMove({
      engine,
      fenBefore,
      move,
      uci: item.uci,
      isBook,
      openingName,
      playerElo
    });

    item.classification = result.classification;
    item.bestMoveSan = result.bestMoveSan;
    item.score = result.playedScore;
    item.scoreFromWhite = result.scoreFromWhite;
    item.isBook = isBook;
    item.openingName = openingName;
    item.facts = result.facts;

    const moveAcc = Math.max(15, Math.round(100 * Math.exp(-0.003 * (result.cpLoss || 0))));
    accuracyScores.push(moveAcc);

    fenBefore = item.fen || fenBefore;

    if (typeof onProgress === 'function') {
      onProgress(i + 1, moveHistory.length);
    }
  }

  return accuracyScores;
}

export { START_FEN };
