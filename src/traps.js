/**
 * Curated opening traps — defender-first training set.
 * Each trap: setup moves → critical position → wrong (bait) vs right (safe) move.
 */

/**
 * @typedef {Object} OpeningTrap
 * @property {string} id
 * @property {string} name
 * @property {string} opening
 * @property {'beginner'|'intermediate'} level
 * @property {'defend'|'attack'} mode - defend = you must avoid the trap
 * @property {string[]} setupMoves - SAN sequence to position BEFORE the critical decision
 * @property {string} baitSan - the natural losing move
 * @property {string} baitUci
 * @property {string} safeSan - the correct defensive (or punishing) move
 * @property {string} safeUci
 * @property {string} principle - one sentence to remember
 * @property {string} ifYouFail - short note when bait is played
 * @property {string} [orientation] - board orientation during drill
 */

/** @type {OpeningTrap[]} */
export const OPENING_TRAPS = [
  {
    id: 'scholars_mate_defend',
    name: "Scholar's Mate (defend f7)",
    opening: 'Italian / Bishop Opening ideas',
    level: 'beginner',
    mode: 'defend',
    setupMoves: ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5'],
    baitSan: 'Nf6',
    baitUci: 'g8f6',
    safeSan: 'g6',
    safeUci: 'g7g6',
    principle: 'When the queen hits h5 aiming at f7, kick it with …g6 (or defend f7) — do not ignore mate threats to “develop.”',
    ifYouFail: '…Nf6?? walks into Qxf7# — always scan checks and mate threats first.',
    orientation: 'black'
  },
  {
    id: 'fried_liver_defend',
    name: 'Fried Liver — meet Ng5 with …d5',
    opening: 'Two Knights Defense',
    level: 'beginner',
    mode: 'defend',
    setupMoves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'],
    baitSan: 'h6',
    baitUci: 'h7h6',
    safeSan: 'd5',
    safeUci: 'd7d5',
    principle: 'Knight on g5 attacking f7 is an alarm: play …d5, opening the center and blocking the bishop.',
    ifYouFail: '…h6 does not stop Nxf7 ideas cleanly. …d5 is the standard antidote.',
    orientation: 'black'
  },
  {
    id: 'blackburne_shilling_defend',
    name: 'Blackburne Shilling — do not take on e5',
    opening: 'Italian Game',
    level: 'beginner',
    mode: 'defend',
    setupMoves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4'],
    baitSan: 'Nxe5',
    baitUci: 'f3e5',
    safeSan: 'Nxd4',
    safeUci: 'f3d4',
    principle: 'After …Nd4, refuse the e5 pawn. Capture on d4 or play solidly — greed loses to …Qg5.',
    ifYouFail: 'Nxe5? meets …Qg5 with dual threats on the knight and g2.',
    orientation: 'white'
  },
  {
    id: 'legal_mate_pattern',
    name: "Légal's Mate pattern (don't grab the queen)",
    opening: 'Philidor / Italian-type',
    level: 'intermediate',
    mode: 'defend',
    // Position where Black must not take the "free" queen after Nxe5
    setupMoves: ['e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6', 'Nxe5'],
    baitSan: 'Bxd1',
    baitUci: 'g4d1',
    safeSan: 'dxe5',
    safeUci: 'd6e5',
    principle: 'If a knight sacrifice opens a check on f7, calculate the full line before taking the queen.',
    ifYouFail: 'Bxd1?? allows Bxf7+ and Nd5# — classic Légal mate net.',
    orientation: 'black'
  },
  {
    id: 'elephant_trap_attack',
    name: 'Elephant Trap (punish Nxd5)',
    opening: "Queen's Gambit Declined",
    level: 'intermediate',
    mode: 'attack',
    setupMoves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Nbd7', 'cxd5', 'exd5', 'Nxd5'],
    baitSan: 'h6',
    baitUci: 'h7h6',
    safeSan: 'Nxd5',
    safeUci: 'f6d5',
    principle: 'When White “wins” a pawn with Nxd5 in this QGD line, …Nxd5! and after Bxd8, …Bb4+ recovers the queen.',
    ifYouFail: 'Missing …Nxd5 leaves White a clean extra pawn. The pin on the queen is the theme.',
    orientation: 'black'
  },
  {
    id: 'fishing_pole_defend',
    name: 'Fishing Pole — do not open the h-file',
    opening: 'Ruy Lopez',
    level: 'intermediate',
    mode: 'defend',
    setupMoves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O', 'Ng4', 'h3'],
    baitSan: 'hxg4',
    baitUci: 'h3g4',
    safeSan: 'd3',
    safeUci: 'd2d3',
    principle: 'Against …Ng4, prefer calm central moves. Taking on g4 can open the h-file onto your castled king if Black follows with …h5.',
    ifYouFail: 'hxg4 is not always losing, but it is the move the Fishing Pole wants — calculate …h5 before you take.',
    orientation: 'white'
  },
  {
    id: 'stafford_defend',
    name: 'Stafford Gambit — take on c6, stay solid',
    opening: "Petrov's Defense",
    level: 'intermediate',
    mode: 'defend',
    setupMoves: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6'],
    baitSan: 'Nf3',
    baitUci: 'e5f3',
    safeSan: 'Nxc6',
    safeUci: 'e5c6',
    principle: 'Against the Stafford (…Nc6), Nxc6 is the standard way to simplify. Retreating without a plan hands Black the initiative.',
    ifYouFail: 'Passive knight retreats let Black develop with tempo. Capture on c6 and develop normally.',
    orientation: 'white'
  },
  {
    id: 'copycat_scholars_white',
    name: "Don't rush Qh5 yourself (anti-Scholar's)",
    opening: 'Open Game',
    level: 'beginner',
    mode: 'defend',
    setupMoves: ['e4', 'e5'],
    baitSan: 'Qh5',
    baitUci: 'd1h5',
    safeSan: 'Nf3',
    safeUci: 'g1f3',
    principle: 'Develop knights before early queen sorties. Qh5 only works if Black ignores f7 — good players punish early queens.',
    ifYouFail: 'Early Qh5 is not always a blunder, but Nf3 is the professional developing move.',
    orientation: 'white'
  }
];

/**
 * Play setup moves on a Chess instance; returns FEN at critical position.
 * @param {import('chess.js').Chess} chess
 * @param {string[]} setupMoves
 */
export function applySetupMoves(chess, setupMoves) {
  for (const san of setupMoves) {
    const m = chess.move(san);
    if (!m) {
      throw new Error(`Illegal setup move: ${san}`);
    }
  }
  return chess.fen();
}

export function getTrapById(id) {
  return OPENING_TRAPS.find((t) => t.id === id) || null;
}

export function trapsByLevel(level) {
  if (!level || level === 'all') return OPENING_TRAPS;
  return OPENING_TRAPS.filter((t) => t.level === level);
}
