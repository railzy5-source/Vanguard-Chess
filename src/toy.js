/**
 * Toy Controller (Lovense over Web Bluetooth)
 *
 * Turns the quality of the player's move into a vibration:
 *   better move  ->  stronger and longer buzz.
 * Weak moves (Inaccuracy / Mistake / Blunder) give no buzz at all.
 *
 * Uses the browser's Web Bluetooth API, so no Python and no server is needed.
 * Works in Chrome / Edge (desktop + Android) over https:// or localhost.
 * It does NOT work in Safari or any iPhone/iPad browser.
 *
 * The commands are the plain-text Lovense protocol, e.g. "Vibrate:10;"
 * (level 0-20), as documented by the openble-lovense project.
 */

// Service UUIDs used by different Lovense generations. Web Bluetooth needs
// them listed up front, otherwise the browser will not let us talk to them.
const LOVENSE_SERVICES = [
  '0000fff0-0000-1000-8000-00805f9b34fb', // older Max / Nora
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Lush / Hush and many others
  '50300001-0024-4bd4-bbd5-a6920e4c5653', // Edge
  '57300001-0023-4bd4-bbd5-a6920e4c5653', // Domi
  '42450001-0023-4bd4-bbd5-a6920e4c5653', // newer Max ("be" model)
  '5a300001-0023-4bd4-bbd5-a6920e4c5653',
  '5a300001-0024-4bd4-bbd5-a6920e4c5653',
  '53300001-0023-4bd4-bbd5-a6920e4c5653',
  '53300001-0024-4bd4-bbd5-a6920e4c5653',
  '45500001-0023-4bd4-bbd5-a6920e4c5653',
  '45500001-0024-4bd4-bbd5-a6920e4c5653',
  '45440001-0023-4bd4-bbd5-a6920e4c5653', // Gush ("ED" model)
  '45440001-0024-4bd4-bbd5-a6920e4c5653',
];

/**
 * How each move quality maps to a buzz.
 * level = 0-20 (Lovense scale), ms = how long it lasts.
 * Change these numbers to tune the feel.
 */
export const REWARD_TABLE = {
  Brilliant:  { level: 20, ms: 3500 },
  'Best Move': { level: 16, ms: 2500 },
  Excellent:  { level: 12, ms: 1800 },
  Good:       { level: 8,  ms: 1200 },
  Book:       { level: 5,  ms: 800 },
  // Inaccuracy, Mistake, Blunder: no entry = no buzz
};

// Newer Lovense toys use a service ID shaped like XXXX0001-00YY-4bd4-bbd5-a6920e4c5653,
// where XXXX is two letters of the model code written as hex. We don't know the model
// in advance, so ask the browser for every likely combination.
(function addGeneratedServices() {
  const hex = (c) => c.charCodeAt(0).toString(16);
  const seconds = ['0', 'E', 'A', 'B', 'C'];
  for (let a = 65; a <= 90; a++) {
    for (const b of seconds) {
      for (const suffix of ['0023', '0024']) {
        const id = `${hex(String.fromCharCode(a))}${hex(b)}0001-${suffix}-4bd4-bbd5-a6920e4c5653`;
        if (!LOVENSE_SERVICES.includes(id)) LOVENSE_SERVICES.push(id);
      }
    }
  }
})();

const SETTINGS_KEY = 'vanguard_toy_settings';

export class ToyController {
  constructor() {
    this.device = null;
    this.tx = null;
    this.queue = Promise.resolve();
    this.stopTimer = null;
    this.listeners = new Set();

    const saved = this.loadSettings();
    this.enabled = saved.enabled;
    // Safety cap: nothing the game does can go above this level.
    this.maxLevel = saved.maxLevel;
  }

  static get supported() {
    return typeof navigator !== 'undefined' && !!navigator.bluetooth;
  }

  get connected() {
    return !!(this.device && this.device.gatt && this.device.gatt.connected && this.tx);
  }

  loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      return {
        enabled: s.enabled !== false,
        maxLevel: Number.isFinite(s.maxLevel) ? Math.min(20, Math.max(1, s.maxLevel)) : 10
      };
    } catch {
      return { enabled: true, maxLevel: 10 };
    }
  }

  saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        enabled: this.enabled,
        maxLevel: this.maxLevel
      }));
    } catch { /* storage unavailable, fine */ }
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) this.stop();
    this.saveSettings();
  }

  setMaxLevel(level) {
    this.maxLevel = Math.min(20, Math.max(1, Math.round(level)));
    this.saveSettings();
  }

  /** Call with a function(statusText, connectedBool) to hear about changes. */
  onStatus(fn) { this.listeners.add(fn); }
  emit(text) { this.listeners.forEach(fn => fn(text, this.connected)); }

  /** Must be called from a click handler (browsers require a user gesture). */
  async connect() {
    if (!ToyController.supported) {
      throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge (not Safari / iPhone).');
    }
    this.emit('Choose your toy in the browser popup…');
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'LVS-' }, { namePrefix: 'LOVE-' }],
      optionalServices: LOVENSE_SERVICES
    });
    this.device.addEventListener('gattserverdisconnected', () => {
      this.tx = null;
      this.emit('Toy disconnected');
    });

    const server = await this.device.gatt.connect();
    let services = [];
    try {
      services = await server.getPrimaryServices();
    } catch (err) {
      this.device.gatt.disconnect();
      throw new Error(`Toy "${this.device.name}" uses a Bluetooth channel I don't recognise yet. Send this name to the developer.`);
    }

    // Find the characteristic we can write commands to.
    for (const svc of services) {
      const chars = await svc.getCharacteristics();
      const writable = chars.find(c => c.properties.write || c.properties.writeWithoutResponse);
      if (writable) { this.tx = writable; break; }
    }
    if (!this.tx) {
      this.device.gatt.disconnect();
      throw new Error('Connected, but could not find a command channel on this toy.');
    }
    this.emit(`Connected: ${this.device.name || 'toy'}`);
  }

  disconnect() {
    this.stop();
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    this.tx = null;
    this.emit('Disconnected');
  }

  /** Writes are queued so commands never overlap. */
  send(text) {
    if (!this.connected) return Promise.resolve();
    const bytes = new TextEncoder().encode(text);
    this.queue = this.queue.then(async () => {
      try {
        if (this.tx.properties.writeWithoutResponse) {
          await this.tx.writeValueWithoutResponse(bytes);
        } else {
          await this.tx.writeValueWithResponse(bytes);
        }
      } catch (err) {
        console.error('Toy write failed:', err);
      }
    });
    return this.queue;
  }

  /** Buzz at `level` (0-20) for `ms`, then stop. Always clamped to the user's cap. */
  async vibrate(level, ms) {
    if (!this.enabled || !this.connected) return;
    const safe = Math.min(this.maxLevel, Math.max(0, Math.round(level)));
    if (safe <= 0) return;
    clearTimeout(this.stopTimer);
    await this.send(`Vibrate:${safe};`);
    this.stopTimer = setTimeout(() => this.stop(), ms);
  }

  /** Stops right now. Safe to call any time. */
  stop() {
    clearTimeout(this.stopTimer);
    this.stopTimer = null;
    return this.send('Vibrate:0;');
  }

  /** The game calls this after it has graded the player's move. */
  rewardForMove(classification) {
    const r = REWARD_TABLE[classification];
    if (!r) return this.stop(); // weak move: make sure nothing is still buzzing
    return this.vibrate(r.level, r.ms);
  }
}
