/**
 * Coach Naomi - Coach Dialogue & Expression Logic
 * AI Grandmaster Chess Coach - Deep tactical, positional, and enemy threat breakdown.
 * Now with LLM integration for deep explanations (falls back to heuristic).
 */

import hikariAvatar from './assets/images/hikari_coach_avatar_1784810444071.jpg';
import { FactsEngine } from './factsEngine.js';
import { MoveClassifier } from './classifier.js';

export const COACH_IDENTITIES = {
  hikari: {
    name: 'Naomi',
    title: 'AI Grandmaster Coach',
    avatar: hikariAvatar,
    greeting: "Hello! I'm Coach Naomi, your AI Grandmaster Coach. Ready to calculate sharp tactics, master opening theory, and elevate your chess game? Let's get started!"
  }
};

export class CoachNaomi {
  constructor(identityKey = 'hikari') {
    this.identityKey = 'hikari';
    this.container = null;
    this.bubbleElement = null;
    this.avatarElement = null;
    this.emotionElement = null;
    this.nameElement = null;
    this.titleElement = null;
    this.ttsBtnElement = null;
    this.currentEmotion = 'tactical';
    this.ttsEnabled = false;
    this.lastRationale = '';
    this.lastWarning = '';
    this.speechSynth = window.speechSynthesis || null;
    this.cachedVoices = [];

    if (this.speechSynth) {
      this.loadVoices();
      if (this.speechSynth.onvoiceschanged !== undefined) {
        this.speechSynth.onvoiceschanged = () => this.loadVoices();
      }
    }
  }

  loadVoices() {
    if (!this.speechSynth) return;
    this.cachedVoices = this.speechSynth.getVoices() || [];
  }

  toggleTts() {
    this.ttsEnabled = !this.ttsEnabled;
    if (!this.ttsEnabled && this.speechSynth) {
      this.speechSynth.cancel();
    }
    if (this.ttsBtnElement) {
      this.ttsBtnElement.textContent = this.ttsEnabled ? 'Voice ON' : 'Voice OFF';
      this.ttsBtnElement.className = `text-[10px] px-2 py-0.5 rounded-full border transition-all cursor-pointer font-bold ${
        this.ttsEnabled
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
          : 'bg-zinc-800 text-zinc-500 border-zinc-700'
      }`;
    }
    return this.ttsEnabled;
  }

  speakTts(text) {
    if (!this.ttsEnabled || !this.speechSynth) return;

    try {
      this.speechSynth.cancel();

      // Strip emojis and markdown symbols for cleaner speech
      const cleanText = text.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}👑💕✨😊😮💪😏♟️↩️🏳️🎉❌💡🔍]/gu, '').trim();

      if (!cleanText) return;

      const utterance = new SpeechSynthesisUtterance(cleanText);

      const voices = this.cachedVoices.length ? this.cachedVoices : this.speechSynth.getVoices();
      const femaleVoice = voices.find(v => 
        v.lang.startsWith('en') && (
          v.name.toLowerCase().includes('female') ||
          v.name.toLowerCase().includes('google us english') ||
          v.name.toLowerCase().includes('samantha') ||
          v.name.toLowerCase().includes('victoria') ||
          v.name.toLowerCase().includes('zira') ||
          v.name.toLowerCase().includes('karen') ||
          v.name.toLowerCase().includes('natural')
        )
      ) || voices.find(v => v.lang.startsWith('en'));

      if (femaleVoice) {
        utterance.voice = femaleVoice;
      }

      utterance.pitch = 1.05;
      utterance.rate = 1.05;

      this.speechSynth.speak(utterance);
    } catch (e) {
      console.warn('Speech synthesis error:', e);
    }
  }

  /**
   * Binds UI elements for Coach display
   */
  mount(containerId) {
    this.container = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
    if (!this.container) return;

    this.renderContainer();
    const currentCoach = COACH_IDENTITIES[this.identityKey];
    this.speak(currentCoach.greeting, 'supportive');
  }

  setCoachIdentity(key) {
    if (COACH_IDENTITIES[key]) {
      this.identityKey = key;
      const coach = COACH_IDENTITIES[key];
      if (this.nameElement) this.nameElement.textContent = coach.name;
      if (this.titleElement) this.titleElement.textContent = coach.title;
      if (this.avatarElement) this.avatarElement.src = coach.avatar;
      this.speak(coach.greeting, 'happy');
    }
  }

  /**
   * Render Coach layout HTML inside container
   */
  renderContainer() {
    const coach = COACH_IDENTITIES.hikari;

    this.container.innerHTML = `
      <div class="coach-card bg-[#16161a] border border-[#2a2a2e] rounded-xl overflow-hidden flex flex-col shadow-xl transition-all duration-300 hover:border-blue-500/30">
        <!-- Sleek and Compact Coach Profile Header -->
        <div class="p-4 bg-[#1a1a20] border-b border-[#2a2a2e] flex items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div class="relative w-12 h-12 rounded-full overflow-hidden border-2 border-blue-500/40 shadow-lg shrink-0">
              <img src="${coach.avatar}" alt="Coach ${coach.name}" class="coach-avatar w-full h-full object-cover opacity-95 transition-transform duration-500 hover:scale-105" referrerPolicy="no-referrer" />
            </div>
            <div>
              <p id="coach-title-label" class="text-[9px] uppercase tracking-wider text-blue-400 font-extrabold">${coach.title}</p>
              <h2 id="coach-name-label" class="text-base font-black text-white tracking-wide">Coach ${coach.name}</h2>
            </div>
          </div>
          <div class="flex flex-col items-end gap-1.5 shrink-0">
            <span id="coach-emotion-badge" class="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/30 shadow-sm">GM Insights</span>
            <button id="coach-tts-toggle-btn" class="text-[9px] px-2 py-0.5 rounded-full border border-zinc-700 bg-zinc-800 text-zinc-400 hover:text-zinc-200 font-bold cursor-pointer transition-all">Voice OFF</button>
          </div>
        </div>
        <!-- Speech Bubble Area -->
        <div class="p-4 bg-[#16161a] relative min-h-[90px]">
          <div id="coach-bubble" class="text-xs md:text-sm text-zinc-200 leading-relaxed font-sans">
            Initializing Grandmaster analysis engine...
          </div>
        </div>
      </div>
    `;

    this.bubbleElement = this.container.querySelector('#coach-bubble');
    this.avatarElement = this.container.querySelector('.coach-avatar');
    this.emotionElement = this.container.querySelector('#coach-emotion-badge');
    this.nameElement = this.container.querySelector('#coach-name-label');
    this.titleElement = this.container.querySelector('#coach-title-label');
    this.ttsBtnElement = this.container.querySelector('#coach-tts-toggle-btn');

    if (this.ttsBtnElement) {
      this.ttsBtnElement.addEventListener('click', () => this.toggleTts());
    }
  }

  speak(text, emotion = 'tactical', breakdown = null, shouldSpeak = true) {
    if (!this.bubbleElement) return;

    this.currentEmotion = emotion;

    const emotionConfig = {
      happy: { badge: 'Perfect Move', style: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30', ring: 'ring-emerald-500/60' },
      surprised: { badge: 'Brilliant!', style: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30', ring: 'ring-cyan-500/60' },
      supportive: { badge: 'GM Advice', style: 'bg-blue-500/10 text-blue-400 border-blue-500/30', ring: 'ring-blue-500/60' },
      smug: { badge: 'Danger / Mistake', style: 'bg-amber-500/10 text-amber-400 border-amber-500/30', ring: 'ring-amber-500/60' },
      tactical: { badge: 'GM Breakdown', style: 'bg-blue-500/10 text-blue-400 border-blue-500/30', ring: 'ring-blue-500/60' },
      concern: { badge: 'Opponent Threat', style: 'bg-amber-500/10 text-amber-400 border-amber-500/30', ring: 'ring-amber-500/60' },
      opportunity: { badge: 'Opponent Blundered!', style: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30', ring: 'ring-emerald-500/60' }
    };

    const config = emotionConfig[emotion] || emotionConfig.tactical;

    if (this.emotionElement) {
      this.emotionElement.textContent = config.badge;
      this.emotionElement.className = `text-[10px] px-2.5 py-0.5 rounded-full border ${config.style}`;
    }

    if (this.avatarElement) {
      this.avatarElement.className = `coach-avatar w-full h-full object-cover opacity-90 transition-transform duration-500 hover:scale-105 ring-2 ${config.ring}`;
    }

    this.bubbleElement.style.opacity = '0.4';
    setTimeout(() => {
      if (breakdown) {
        if (breakdown.warning !== undefined && breakdown.warning !== null) {
          this.lastWarning = breakdown.warning;
        }

        const begInsight = breakdown.beginnerInsight || breakdown.rationale;
        const advInsight = breakdown.advancedInsight || (!breakdown.beginnerInsight ? breakdown.rationale : '');
        const enemyPlan = breakdown.enemyPlan;
        const warning = this.lastWarning;

        // Determine initial tab to focus
        let initialTab = 'beginner';
        if (!begInsight && advInsight) initialTab = 'advanced';
        else if (!begInsight && !advInsight && enemyPlan) initialTab = 'opponent';
        else if (!begInsight && !advInsight && !enemyPlan && warning) initialTab = 'hazards';

        this.activeTab = initialTab;

        let tabsHtml = `<div class="flex flex-wrap gap-1 border-b border-[#2a2a2e] pb-1.5 mb-2 font-sans overflow-x-auto whitespace-nowrap scrollbar-none">`;
        let cardsHtml = '';

        if (begInsight && begInsight.trim().length > 0) {
          const isActive = initialTab === 'beginner';
          tabsHtml += `
            <button data-tab="beginner" onclick="window.app.coach.switchTab('beginner')" class="coach-tab-btn px-2.5 py-0.5 text-[10px] font-bold rounded transition-all cursor-pointer border ${
              isActive ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' : 'bg-[#252529] text-zinc-400 border-transparent hover:text-zinc-200'
            }">
              🐣 Beginner
            </button>`;
          cardsHtml += `
            <div data-tab="beginner" class="coach-tab-card p-2.5 bg-emerald-950/15 rounded-lg border border-emerald-500/15 text-xs transition-colors hover:border-emerald-500/25 ${isActive ? '' : 'hidden'}">
              <div class="font-bold text-emerald-400 flex items-center gap-1.5 mb-1 text-[11px]">
                <span>🐣</span> Beginner's Lens
              </div>
              <p class="text-zinc-300 leading-normal font-sans">${begInsight}</p>
            </div>`;
        }

        if (advInsight && advInsight.trim().length > 0) {
          const isActive = initialTab === 'advanced';
          tabsHtml += `
            <button data-tab="advanced" onclick="window.app.coach.switchTab('advanced')" class="coach-tab-btn px-2.5 py-0.5 text-[10px] font-bold rounded transition-all cursor-pointer border ${
              isActive ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' : 'bg-[#252529] text-zinc-400 border-transparent hover:text-zinc-200'
            }">
              🧠 GM Lens
            </button>`;
          cardsHtml += `
            <div data-tab="advanced" class="coach-tab-card p-2.5 bg-blue-950/15 rounded-lg border border-blue-500/15 text-xs transition-colors hover:border-blue-500/25 ${isActive ? '' : 'hidden'}">
              <div class="font-bold text-blue-400 flex items-center gap-1.5 mb-1 text-[11px]">
                <span>🧠</span> Grandmaster's Lens
              </div>
              <p class="text-zinc-300 leading-normal font-sans">${advInsight}</p>
            </div>`;
        }

        if (enemyPlan && enemyPlan.trim().length > 0) {
          const isActive = initialTab === 'opponent';
          tabsHtml += `
            <button data-tab="opponent" onclick="window.app.coach.switchTab('opponent')" class="coach-tab-btn px-2.5 py-0.5 text-[10px] font-bold rounded transition-all cursor-pointer border ${
              isActive ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' : 'bg-[#252529] text-zinc-400 border-transparent hover:text-zinc-200'
            }">
              🔮 Opponent Plan
            </button>`;
          cardsHtml += `
            <div data-tab="opponent" class="coach-tab-card p-2.5 bg-purple-950/15 rounded-lg border border-purple-500/15 text-xs transition-colors hover:border-purple-500/25 ${isActive ? '' : 'hidden'}">
              <div class="font-bold text-purple-400 flex items-center gap-1.5 mb-1 text-[11px]">
                <span>🔮</span> Opponent Intention
              </div>
              <p class="text-zinc-300 leading-normal font-sans">${enemyPlan}</p>
            </div>`;
        }

        if (warning && warning.trim().length > 0) {
          const isActive = initialTab === 'hazards';
          tabsHtml += `
            <button data-tab="hazards" onclick="window.app.coach.switchTab('hazards')" class="coach-tab-btn px-2.5 py-0.5 text-[10px] font-bold rounded transition-all cursor-pointer border ${
              isActive ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' : 'bg-[#252529] text-zinc-400 border-transparent hover:text-zinc-200'
            }">
              ⚠️ Hazards
            </button>`;
          cardsHtml += `
            <div data-tab="hazards" class="coach-tab-card p-2.5 bg-amber-950/15 rounded-lg border border-amber-500/15 text-xs transition-colors hover:border-amber-500/25 ${isActive ? '' : 'hidden'}">
              <div class="font-bold text-amber-400 flex items-center gap-1.5 mb-1 text-[11px]">
                <span>⚠️</span> Hazards Checklist
              </div>
              <p class="text-zinc-300 leading-normal font-sans">${warning}</p>
            </div>`;
        }

        tabsHtml += `</div>`;

        // Render Refutation Simulator Button
        let refutationBtnHtml = '';
        if (emotion === 'smug' || emotion === 'concern') {
          refutationBtnHtml = `
            <button id="btn-simulate-refutation" onclick="window.app.startRefutationTraining()" class="mt-2 w-full py-2 px-3 bg-red-950/40 hover:bg-red-900/40 text-red-300 hover:text-red-200 border border-red-500/30 font-extrabold text-xs rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm">
              <span>⚔️</span> Play Out Mistake (Refutation)
            </button>`;
        }

        this.bubbleElement.innerHTML = `
          <p class="font-bold text-white text-xs mb-2 border-b border-[#2a2a2e] pb-1">${text}</p>
          ${tabsHtml}
          <div class="flex flex-col gap-1 mt-1">${cardsHtml}</div>
          ${refutationBtnHtml}
        `;
      } else {
        this.lastRationale = '';
        this.lastWarning = '';
        this.bubbleElement.textContent = text;
      }
      this.bubbleElement.style.opacity = '1';
      if (shouldSpeak) {
        this.speakTts(text);
      }
    }, 120);
  }

  /**
   * Generates custom strategic explanations dynamically based on piece type, move attributes, and randomness
   */
  getDynamicStrategicAdvice(moveResult) {
    const san = moveResult.san || '';
    const piece = moveResult.piece || '';

    // Castling
    if (san === 'O-O' || san === 'O-O-O') {
      return {
        text: `Fantastic castling choice (${san})!`,
        emotion: 'happy',
        breakdown: {
          rationale: "Continues coordination by tucking your king safely away and bringing the rook to an active central file.",
          enemyPlan: "Opponent must now pivot their plans from central execution to preparing a flank attack or pawn storm.",
          warning: "Keep an eye on any back-rank checkmate threats and avoid pushing kingside pawns recklessly."
        }
      };
    }

    // Queen Move
    if (piece === 'q' || san.startsWith('Q')) {
      const queens = [
        {
          rationale: "Activates your most powerful attacker, claiming strong control over lines and squares of both colors.",
          enemyPlan: "Opponent will look to find intermediate tempos by attacking your Queen with minor pieces.",
          warning: "Be mindful of pinning tactics and double-check that your Queen cannot be trapped by a surprise pawn blockade."
        },
        {
          rationale: "Positions the Queen to support central breaks or coordinate with active minor pieces for tactical threats.",
          enemyPlan: "Opponent is likely setting up a solid shield of defenders to deny the Queen any immediate penetration squares.",
          warning: "Watch out for discovered attacks from enemy long-range rooks or bishops hidden behind other pieces."
        }
      ];
      const selected = queens[Math.floor(Math.random() * queens.length)];
      return {
        text: `Maneuvering the heavy Queen with ${san}!`,
        emotion: 'tactical',
        breakdown: selected
      };
    }

    // Knight Move
    if (piece === 'n' || san.startsWith('N')) {
      const knights = [
        {
          rationale: "Positions the Knight to control the vital central hubs, preparing a future leap into an enemy outpost.",
          enemyPlan: "Opponent is scanning for pawn breaks or minor piece exchanges to drive your active knight back.",
          warning: "Ensure your Knight retains flexible retreat squares and is not pinned to key targets behind it."
        },
        {
          rationale: "Improves piece development and prepares tactical forks, taking advantage of the Knight's unique L-shaped jump.",
          enemyPlan: "Opponent is trying to restrict your landing spots and cover weak squares on their 3rd and 4th ranks.",
          warning: "Always look out for long-range enemy bishop pins that restrict your Knight's mobility!"
        }
      ];
      const selected = knights[Math.floor(Math.random() * knights.length)];
      return {
        text: `Positioning the Knight to strike with ${san}!`,
        emotion: 'tactical',
        breakdown: selected
      };
    }

    // Bishop Move
    if (piece === 'b' || san.startsWith('B')) {
      const bishops = [
        {
          rationale: "Positions the Bishop along a powerful open diagonal, pinning key defenders or pointing directly at the enemy king.",
          enemyPlan: "Opponent is looking to play defensive pawn chains to blunt your bishop's long-range diagonal scope.",
          warning: "Be careful not to block your own bishop behind your own fixed central pawns!"
        },
        {
          rationale: "Develops the bishop to a stable diagonal while maintaining a flexible defense of your own camp.",
          enemyPlan: "Opponent wants to challenge your active bishop using their minor pieces or direct pawn expansion.",
          warning: "Watch out for flank pawn pushes that could trap your bishop on the edge of the board."
        }
      ];
      const selected = bishops[Math.floor(Math.random() * bishops.length)];
      return {
        text: `Activating the Bishop with ${san}!`,
        emotion: 'tactical',
        breakdown: selected
      };
    }

    // Rook Move
    if (piece === 'r' || san.startsWith('R')) {
      const rooks = [
        {
          rationale: "Controls or challenges a critical open/semi-open file, expanding your rook's scanning range across the board.",
          enemyPlan: "Opponent is aiming to double their own rooks on the file or blockade it with a knight block.",
          warning: "Make sure you don't allow enemy pieces to infiltrate your 7th or 8th rank behind your active rook!"
        },
        {
          rationale: "Positions the rook to support a central breakthrough or prepare a lift to the third/fourth rank.",
          enemyPlan: "Opponent will try to create a tactical diversion on the other flank to draw your rook away.",
          warning: "Keep your back rank secure from unexpected back-rank checkmate threats!"
        }
      ];
      const selected = rooks[Math.floor(Math.random() * rooks.length)];
      return {
        text: `Mobilizing the Rook with ${san}!`,
        emotion: 'tactical',
        breakdown: selected
      };
    }

    // King Move
    if (piece === 'k' || san.startsWith('K')) {
      return {
        text: `Improving King safety with ${san}.`,
        emotion: 'supportive',
        breakdown: {
          rationale: "Moves the king out of a potentially active pin or prepares safe defensive shelter.",
          enemyPlan: "Opponent will seek immediate checks to keep your King exposed in the center.",
          warning: "Ensure your King is guarded by a healthy pawn shield and adjacent active pieces."
        }
      };
    }

    // Pawn Moves / General Pawn Advances
    const pawns = [
      {
        rationale: "Fights for central real estate, expanding territory while opening lines for your bishops and queen.",
        enemyPlan: "Opponent is preparing to chip away at your center using flank pawn strikes or active piece pressure.",
        warning: "Remember, pawns cannot walk backward! Every advance leaves permanent weak squares behind it."
      },
      {
        rationale: "Strengthens your pawn chain, locking down vital entry points and shutting down opponent bishop diagonals.",
        enemyPlan: "Opponent is scanning for a tactical breakthrough or sacrifice to break your pawn shield open.",
        warning: "Be alert to any backward pawns that can become a permanent target for your opponent."
      },
      {
        rationale: "Prepares a critical pawn lever, aiming to open files and lines for your pieces to infiltrate.",
        enemyPlan: "Opponent wants to close the position or initiate a trade to neutralize your space advantage.",
        warning: "Calculate thoroughly before pushing to ensure you don't drop a key central pawn in the process."
      }
    ];
    const selected = pawns[Math.floor(Math.random() * pawns.length)];
    return {
      text: `Advancing pawns with ${san}!`,
      emotion: 'tactical',
      breakdown: selected
    };
  }

  getEmotionByClass(classification) {
    switch (classification) {
      case 'Brilliant': return 'surprised';
      case 'Best Move': return 'happy';
      case 'Excellent': return 'happy';
      case 'Book': return 'supportive';
      case 'Good': return 'supportive';
      case 'Inaccuracy': return 'smug';
      case 'Mistake': return 'smug';
      case 'Blunder': return 'smug';
      default: return 'tactical';
    }
  }

  /**
   * Maps the opponent's actual move classification to a coach emotion/badge
   */
  getOpponentEmotionByClass(classification) {
    switch (classification) {
      case 'Brilliant':
      case 'Best Move':
      case 'Excellent':
        return 'concern';       // Opponent played very well - stay alert
      case 'Blunder':
      case 'Mistake':
        return 'opportunity';   // Opponent slipped up - good news for you
      case 'Inaccuracy':
      case 'Good':
      case 'Book':
        return 'tactical';      // Nothing alarming either way
      default:
        return 'tactical';
    }
  }

  /**
   * Computes position facts using FactsEngine
   */
  computePositionFacts(game) {
    if (!game) return null;
    try {
      const facts = FactsEngine.analyze(game);
      if (!facts) return null;

      const hangingCurrent = facts.hangingPieces ? facts.hangingPieces.filter(h => h.isOwnerTurn) : [];
      const hangingOpponent = facts.hangingPieces ? facts.hangingPieces.filter(h => !h.isOwnerTurn) : [];

      return {
        inCheck: facts.inCheck || false,
        isCheckmate: facts.isCheckmate || false,
        hangingCurrent,
        hangingOpponent,
        forks: facts.forks || [],
        materialDelta: facts.materialDelta || 0
      };
    } catch (e) {
      console.warn('Error computing position facts:', e);
      return null;
    }
  }

  /**
   * React to player or opponent move events with detailed GM analysis
   * Uses LLM for deep explanations if available, falls back to heuristic
   */
  async reactToMove(moveResult) {
    // Get LLM explanation if available (through global app reference)
    let llmExplanation = null;
    if (moveResult.game && window.app?.llmCoach) {
      try {
        // Ensure we have facts
        let facts = moveResult.facts;
        if (!facts) {
          facts = this.computePositionFacts(moveResult.game);
        }
        // Get LLM explanation with proper error handling
        if (window.app.llmCoach.isReady()) {
          llmExplanation = await window.app.llmCoach.getDeepExplanation(moveResult, moveResult.game, facts);
        }
      } catch (e) {
        console.warn('LLM explanation failed:', e);
        llmExplanation = null;
      }
    }

    // BOOK MOVE — Override everything, don't penalize principled opening moves
    if (moveResult.isBook) {
      const bookLines = [
        `📖 Solid opening theory! The ${moveResult.openingName || 'opening'} — a principled, sound choice for steady development.`,
        `📖 The ${moveResult.openingName || 'opening'} is perfectly playable! Grandmasters trust this system.`,
        `📖 Great opening choice! The ${moveResult.openingName || 'opening'} establishes a strong, safe position.`
      ];
      
      this.speak(
        bookLines[Math.floor(Math.random() * bookLines.length)],
        'supportive',
        {
          rationale: llmExplanation?.rationale || `This is a well-established opening line. ${moveResult.openingName || 'This opening'} focuses on solid development and central control without overextending.`,
          enemyPlan: llmExplanation?.enemyPlan || `Your opponent will likely challenge your center with pawn breaks or try to trade off your active pieces.`,
          warning: llmExplanation?.warning || `Stay alert for tactical threats and keep your pieces well-coordinated.`
        },
        true
      );
      return;
    }

    // Checkmate
    if (moveResult.isCheckmate) {
      if (moveResult.isPlayer) {
        this.speak("BOOM! Checkmate! You calculated that line clean to the end. Absolute perfection!", 'surprised', null, true);
      } else {
        this.speak("Checkmate on the board! Don't worry, let's look at the critical turning point in Deep Dive.", 'supportive', null, false);
      }
      return;
    }

    // Player move
    if (moveResult.isPlayer) {
      const classification = moveResult.classification || 'Good';
      const san = moveResult.san || '';

      // Use LLM explanation if available and valid
      if (llmExplanation && llmExplanation.text && llmExplanation.text.trim().length > 0) {
        this.speak(llmExplanation.text, this.getEmotionByClass(classification), llmExplanation, true);
        return;
      }

      // Fallback: heuristic responses
      const bestMoveSan = moveResult.bestMoveSan || '';
      let text = '';
      let rationale = '';
      let enemyPlan = moveResult.enemyPlan || `Opponent will look to challenge your piece structure and find active tactical counterplay.`;
      let warning = moveResult.warning || `Be mindful of long-range lines of sight and make sure your king safety isn't compromised.`;

      if (classification === 'Brilliant') {
        text = `Brilliant finding ${san}! That's a master-level tactical stroke!`;
        rationale = `Perfect choice! This move is a brilliant, master-level tactical stroke. It is the absolute highest quality choice, unleashing immense pressure and seizing direct control over the board.`;
      } else if (classification === 'Best Move') {
        text = `Excellent move! ${san} is the top Stockfish recommendation.`;
        rationale = `Perfect! You played the absolute best move in this position, maintaining optimal board structure, space control, and keeping the initiative fully in your hands.`;
      } else if (classification === 'Excellent') {
        text = `Excellent placement with ${san}!`;
        rationale = `This is an excellent, very high-quality move! It coordinates your forces, improves active piece placement, and maintains your tactical edge over the opponent.`;
      } else if (classification === 'Good') {
        text = `A solid choice with ${san}.`;
        if (bestMoveSan && bestMoveSan !== san) {
          rationale = `This is a good, sound move. However, playing **${bestMoveSan}** would have been better because it takes more active control over the center, coordinates your pieces better, or creates a direct threat.`;
        } else {
          rationale = `This is a good, solid move that develops your position and keeps the game balanced.`;
        }
      } else if (classification === 'Inaccuracy') {
        text = `Inaccuracy detected on ${san}.`;
        if (bestMoveSan && bestMoveSan !== san) {
          rationale = `While playable, ${san} is slightly slow. Playing **${bestMoveSan}** instead would have been much better because it actively coordinates your forces and maintains higher tactical pressure on the opponent.`;
        } else {
          rationale = `This move is slightly slow and lets go of some pressure. Look to play more active minor piece developments in future turns to keep control.`;
        }
      } else if (classification === 'Mistake') {
        text = `A mistake with ${san}.`;
        if (bestMoveSan && bestMoveSan !== san) {
          rationale = `This move lets go of too much control and gives the opponent immediate counterplay. Playing **${bestMoveSan}** instead would have been much better to keep your pieces defended and prevent immediate threats.`;
        } else {
          rationale = `This move gives away your initiative and creates weaknesses. Try to keep your pieces well-coordinated and watch for tactical lines of sight before advancing.`;
        }
      } else if (classification === 'Blunder') {
        text = `Oh no, ${san} is a blunder!`;
        if (bestMoveSan && bestMoveSan !== san) {
          rationale = `This is a severe blunder that compromises your position or drops key material! You should have played **${bestMoveSan}** instead, because it guards critical squares, defends against immediate tactical threats, and keeps your position secure.`;
        } else {
          rationale = `This is a severe blunder that compromises your position or drops key material. Take a breath, secure your defenses, and learn from this line!`;
        }
      } else {
        text = `You played ${san}.`;
        rationale = `This is a decent move. Playing ${bestMoveSan ? `**${bestMoveSan}**` : 'a more central line'} would have been optimal to maximize your active potential.`;
      }

      this.speak(text, this.getEmotionByClass(classification), { rationale, enemyPlan, warning }, true);
      return;
    }

    // Opponent move: track threats and warnings silently, only speak if king in check or direct threat
    const san = moveResult.san || '';
    try {
      const facts = moveResult.facts || this.computePositionFacts(moveResult.game);
      if (facts && facts.inCheck) {
        this.speak(`Opponent played ${san} and put your King in check! Address the threat immediately.`, 'concern', {
          rationale: null,
          enemyPlan: `Opponent is attacking your King.`,
          warning: `Your King is in check.`
        }, true);
      } else if (facts && facts.hangingCurrent && facts.hangingCurrent.length > 0) {
        const h = facts.hangingCurrent[0];
        this.lastWarning = `Opponent's move ${san} threatens your ${h.name} on ${h.square}!`;
      } else {
        this.lastWarning = `Opponent played ${san}. Keep your pieces coordinated and watch for tactical threats.`;
      }
    } catch (e) {
      console.warn('Error tracking opponent move:', e);
    }
    return;
  }

  /**
   * React to Undo action
   */
  reactToUndo() {
    const lines = [
      "Taking that back? No worries, let's look for an even sharper continuation!",
      "Rewinding time! A second chance is always sweet. Make it count!",
      "Undo! Great choice—let's locate a more decisive line."
    ];
    this.speak(lines[Math.floor(Math.random() * lines.length)], 'supportive', null, true);
  }

  /**
   * React to Resign action
   */
  reactToResign() {
    this.speak("Conceding this one? Don't worry. A wise player knows when to reset. Let's jump into Deep Dive and review the critical moment!", 'supportive', null, true);
  }

  /**
   * React when entering Deep Dive mode
   */
  reactToDeepDive() {
    this.speak("Welcome to Deep Dive review! Tap any candidate move in the Branch List to see a 10-ply continuation on the Branch Board!", 'tactical', null, true);
  }

  /**
   * Handles interactive tab switching inside Coach card
   */
  switchTab(tabId) {
    this.activeTab = tabId;
    const container = this.container;
    if (!container) return;

    // Update Tab buttons
    const buttons = container.querySelectorAll('.coach-tab-btn');
    buttons.forEach(btn => {
      const isTarget = btn.getAttribute('data-tab') === tabId;
      if (isTarget) {
        btn.className = 'coach-tab-btn px-2.5 py-0.5 text-[10px] font-bold rounded transition-all cursor-pointer border bg-blue-500/10 text-blue-400 border-blue-500/20';
      } else {
        btn.className = 'coach-tab-btn px-2.5 py-0.5 text-[10px] font-bold rounded transition-all cursor-pointer border bg-[#252529] text-zinc-400 border-transparent hover:text-zinc-200';
      }
    });

    // Toggle Content cards
    const cards = container.querySelectorAll('.coach-tab-card');
    cards.forEach(card => {
      if (card.getAttribute('data-tab') === tabId) {
        card.classList.remove('hidden');
      } else {
        card.classList.add('hidden');
      }
    });
  }
}
