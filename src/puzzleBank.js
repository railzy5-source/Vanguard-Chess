/**
 * Blunder / mistake puzzle bank with lightweight spaced repetition.
 * Stored in localStorage via Storage helpers.
 */

const STORAGE_KEY = 'hikari_chess_puzzle_bank';
const MAX_PUZZLES = 80;

function loadRaw() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

function saveRaw(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_PUZZLES)));
  } catch (e) {
    console.error('Failed to save puzzle bank:', e);
  }
}

/**
 * @typedef {Object} Puzzle
 * @property {string} id
 * @property {string} fen
 * @property {string} bestUci
 * @property {string} bestMoveSan
 * @property {string} playedSan
 * @property {string} classification
 * @property {string} principle
 * @property {string} orientation
 * @property {number} createdAt
 * @property {number} nextReviewAt
 * @property {number} ease - interval multiplier base
 * @property {number} intervalDays
 * @property {number} reps
 * @property {number} lapses
 */

export const PuzzleBank = {
  getAll() {
    return loadRaw();
  },

  /**
   * Add puzzle if not duplicate FEN+bestUci.
   * @returns {Puzzle|null}
   */
  add(puzzleInput) {
    if (!puzzleInput?.fen || !puzzleInput?.bestUci) return null;
    const list = loadRaw();
    const exists = list.some(
      (p) => p.fen === puzzleInput.fen && p.bestUci === puzzleInput.bestUci
    );
    if (exists) return null;

    const now = Date.now();
    /** @type {Puzzle} */
    const puzzle = {
      id: 'pz_' + now + '_' + Math.floor(Math.random() * 1000),
      fen: puzzleInput.fen,
      bestUci: puzzleInput.bestUci,
      bestMoveSan: puzzleInput.bestMoveSan || '',
      playedSan: puzzleInput.playedSan || '',
      classification: puzzleInput.classification || 'Mistake',
      principle: puzzleInput.principle || '',
      orientation: puzzleInput.orientation || 'white',
      createdAt: now,
      nextReviewAt: now, // due immediately
      ease: 2.3,
      intervalDays: 0,
      reps: 0,
      lapses: 0
    };
    list.unshift(puzzle);
    saveRaw(list);
    return puzzle;
  },

  /**
   * Puzzles due for review (nextReviewAt <= now), oldest first.
   */
  getDue(limit = 5) {
    const now = Date.now();
    return loadRaw()
      .filter((p) => p.nextReviewAt <= now)
      .sort((a, b) => a.nextReviewAt - b.nextReviewAt)
      .slice(0, limit);
  },

  countDue() {
    const now = Date.now();
    return loadRaw().filter((p) => p.nextReviewAt <= now).length;
  },

  /**
   * SM-2-ish update after attempt.
   * @param {string} id
   * @param {boolean} success
   */
  recordAttempt(id, success) {
    const list = loadRaw();
    const idx = list.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    const p = list[idx];
    const day = 24 * 60 * 60 * 1000;

    if (success) {
      p.reps = (p.reps || 0) + 1;
      if (p.reps === 1) p.intervalDays = 1;
      else if (p.reps === 2) p.intervalDays = 3;
      else p.intervalDays = Math.round((p.intervalDays || 1) * (p.ease || 2.3));
      p.ease = Math.min(3.0, (p.ease || 2.3) + 0.05);
    } else {
      p.lapses = (p.lapses || 0) + 1;
      p.reps = 0;
      p.intervalDays = 0;
      p.ease = Math.max(1.3, (p.ease || 2.3) - 0.2);
    }
    p.nextReviewAt = Date.now() + Math.max(0, p.intervalDays) * day;
    list[idx] = p;
    saveRaw(list);
    return p;
  },

  delete(id) {
    saveRaw(loadRaw().filter((p) => p.id !== id));
  },

  clear() {
    saveRaw([]);
  }
};
