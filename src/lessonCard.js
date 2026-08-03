/**
 * One-lesson feedback card after Mistake / Blunder / (optional) Inaccuracy.
 * Flow: principle → best move → optional "Play the better move" mini-puzzle.
 */

import { Chess } from 'chess.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Derive a short pedagogical principle from classification + facts.
 */
export function derivePrinciple({ classification, san, bestMoveSan, facts }) {
  if (facts?.inCheck) {
    return 'When in check, only resolving the check matters — capture, block, or move the king.';
  }
  if (facts?.hangingCurrent?.length) {
    const h = facts.hangingCurrent[0];
    return `Don't leave the ${h.name} on ${h.square} hanging. Defend it, move it, or trade it.`;
  }
  if (facts?.hangingOpponent?.length && (classification === 'Mistake' || classification === 'Blunder')) {
    const h = facts.hangingOpponent[0];
    return `Look for free material — the ${h.name} on ${h.square} was available.`;
  }
  if (facts?.forks?.length) {
    return 'Watch for forks: one piece attacking two targets is often decisive.';
  }
  if (classification === 'Blunder') {
    return bestMoveSan
      ? `A blunder often drops material or allows a forced tactic. Prefer ${bestMoveSan} and check every capture and check first.`
      : 'Before releasing a piece, ask: what does my opponent threaten next?';
  }
  if (classification === 'Mistake') {
    return bestMoveSan
      ? `Mistakes concede the initiative. ${bestMoveSan} keeps more control of the key squares.`
      : 'Improve the worst-placed piece and keep everything defended before expanding.';
  }
  if (classification === 'Inaccuracy') {
    return bestMoveSan
      ? `Slightly slow. ${bestMoveSan} develops with more purpose or creates a clearer threat.`
      : 'Prefer moves that develop, castle, or create a concrete threat.';
  }
  return 'Stay coordinated: develop, castle, and keep pieces defended.';
}

/**
 * Short coach headline (max ~12 words).
 */
export function lessonHeadline({ classification, san, bestMoveSan }) {
  if (classification === 'Blunder') {
    return bestMoveSan ? `${san} is a blunder — ${bestMoveSan} was required.` : `${san} is a serious blunder.`;
  }
  if (classification === 'Mistake') {
    return bestMoveSan ? `${san} is a mistake — better is ${bestMoveSan}.` : `${san} is a mistake.`;
  }
  return bestMoveSan ? `${san} is inaccurate — prefer ${bestMoveSan}.` : `${san} is slightly inaccurate.`;
}

/**
 * Show the lesson overlay.
 * @param {Object} opts
 * @param {string} opts.fenBefore - position before the bad move
 * @param {string} opts.playedSan
 * @param {string} opts.bestMoveSan
 * @param {string} opts.bestUci - e.g. e2e4
 * @param {string} opts.classification
 * @param {Object} [opts.facts]
 * @param {string} [opts.orientation] - 'white' | 'black'
 * @param {function} [opts.onContinue] - resume game
 * @param {function} [opts.onPractice] - user wants to try the better move (fenBefore, bestUci)
 * @param {function} [opts.onSavePuzzle] - save to puzzle bank
 */
export function showLessonCard(opts) {
  const {
    fenBefore,
    playedSan,
    bestMoveSan,
    bestUci,
    classification,
    facts,
    orientation = 'white',
    onContinue,
    onPractice,
    onSavePuzzle
  } = opts;

  const existing = document.getElementById('lesson-card-overlay');
  if (existing) existing.remove();

  const principle = derivePrinciple({ classification, san: playedSan, bestMoveSan, facts });
  const headline = lessonHeadline({ classification, san: playedSan, bestMoveSan });
  const severityColor =
    classification === 'Blunder'
      ? 'border-red-500/40 bg-red-950/30'
      : classification === 'Mistake'
        ? 'border-orange-500/40 bg-orange-950/30'
        : 'border-amber-500/40 bg-amber-950/30';

  const overlay = document.createElement('div');
  overlay.id = 'lesson-card-overlay';
  overlay.className =
    'fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-6';

  overlay.innerHTML = `
    <div class="w-full max-w-md bg-[#16161a] border border-[#2a2a2e] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
      <div class="p-4 border-b border-[#2a2a2e] ${severityColor}">
        <div class="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">One lesson</div>
        <h3 class="text-base font-bold text-white leading-snug">${headline}</h3>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto">
        <div class="p-3 rounded-xl bg-[#0d0d0f] border border-[#2a2a2e]">
          <div class="text-[10px] font-bold text-blue-400 uppercase tracking-wider mb-1">Principle</div>
          <p class="text-sm text-zinc-200 leading-relaxed">${principle}</p>
        </div>
        ${
          bestMoveSan
            ? `<div class="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/25">
            <div class="text-[10px] font-bold text-emerald-400 uppercase tracking-wider mb-1">Better move</div>
            <p class="text-sm text-zinc-200 font-mono font-semibold">${bestMoveSan}${bestUci ? ` <span class="text-zinc-500 text-xs">(${bestUci})</span>` : ''}</p>
            <p class="text-[11px] text-zinc-400 mt-1">Compare this idea with what you played (${playedSan}).</p>
          </div>`
            : ''
        }
      </div>
      <div class="p-3 border-t border-[#2a2a2e] flex flex-col sm:flex-row gap-2">
        ${
          bestUci
            ? `<button id="lesson-practice-btn" class="flex-1 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold cursor-pointer">Play the better move</button>`
            : ''
        }
        <button id="lesson-continue-btn" class="flex-1 px-4 py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-bold cursor-pointer">Continue game</button>
        <button id="lesson-save-btn" class="px-3 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 text-xs font-semibold cursor-pointer border border-[#2a2a2e]" title="Save for later practice">Save puzzle</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const close = () => {
    overlay.remove();
  };

  overlay.querySelector('#lesson-continue-btn')?.addEventListener('click', () => {
    close();
    if (typeof onContinue === 'function') onContinue();
  });

  overlay.querySelector('#lesson-practice-btn')?.addEventListener('click', () => {
    close();
    if (typeof onPractice === 'function') {
      onPractice({ fenBefore, bestUci, bestMoveSan, playedSan, orientation });
    }
  });

  overlay.querySelector('#lesson-save-btn')?.addEventListener('click', () => {
    if (typeof onSavePuzzle === 'function') {
      onSavePuzzle({
        fen: fenBefore || START_FEN,
        bestUci,
        bestMoveSan,
        playedSan,
        classification,
        principle,
        orientation
      });
    }
    const btn = overlay.querySelector('#lesson-save-btn');
    if (btn) {
      btn.textContent = 'Saved';
      btn.disabled = true;
    }
  });

  // Click backdrop to continue
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      close();
      if (typeof onContinue === 'function') onContinue();
    }
  });
}

/**
 * Resolve FEN before a move from moveHistory + ply index (1-based history index of the move).
 */
export function fenBeforeMove(moveHistory, plyIndex) {
  if (plyIndex <= 1) return START_FEN;
  const prev = moveHistory[plyIndex - 2];
  return prev?.fen || START_FEN;
}

/**
 * Validate that a user attempt matches bestUci (handles promotion).
 */
export function isCorrectPracticeMove(move, bestUci) {
  if (!move || !bestUci) return false;
  const played = move.from + move.to + (move.promotion || '');
  const alt = move.from + move.to;
  return played === bestUci || alt === bestUci || played === bestUci.slice(0, 4);
}

/**
 * Apply best move on a temp board for preview.
 */
export function positionAfterBest(fenBefore, bestUci) {
  try {
    const g = new Chess(fenBefore);
    g.move({
      from: bestUci.slice(0, 2),
      to: bestUci.slice(2, 4),
      promotion: bestUci.length > 4 ? bestUci[4] : undefined
    });
    return g.fen();
  } catch {
    return fenBefore;
  }
}
