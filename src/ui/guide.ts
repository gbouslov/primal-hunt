// First-run guidance — objective card, one-shot contextual tips, controls
// overlay (H / ? click). Self-injects styles like hud.ts; stone & bone palette.
// z-index 890: under the HUD (900) so death/round-end overlays cover it.
// Pure DOM — no three.js, no session import beyond the mode type.

import type { SessionMode } from '../game/session';

export type GuideEvent =
  | 'killAnimal' | 'meatGained' | 'lowStamina' | 'lowHunger'
  | 'damaged' | 'nearSpear' | 'weaponReady' | 'mammothMired' | 'noiseDrive';
export type GuideOpts = { mode: SessionMode };

const CARD_MS = 4200; // objective card hold before fade
const TIP_MS = 4000; // contextual tip hold
const FIRST_TIP_DELAY_MS = CARD_MS + 700; // let the objective card clear first

// [BRACKETS] render as ember key-caps via setRich().
const TIPS: Record<GuideEvent, string> = {
  weaponReady: '[1] – [9]/[0] — WEAPONS; [5] TORCH DRIVES HERDS; [6] ROCK SPOOKS; [0] BOLAS ENTANGLE',
  killAnimal: "IT'S DOWN — WALK TO THE CARCASS AND [HOLD E] TO BUTCHER",
  meatGained: 'MEAT +6 — PRESS [Q] TO FEED THE FIRE',
  lowStamina: "YOU'RE WINDED — STOP SPRINTING",
  // FEAST FLIP: no starvation. This fires once early to teach the feast loop.
  lowHunger: 'FEED THE FIRE [Q] — GROW THE FEAST, EARN WELL-FED',
  damaged: 'WOUNDED — HEALTH RETURNS WHEN YOU REST',
  nearSpear: 'WALK OVER YOUR SPEAR TO RECOVER IT',
  noiseDrive: 'ROCK IMPACTS SPOOK HERDS — THROW BEHIND THEM TO DRIVE',
  // SIGNATURE MECHANIC: fires on breakthrough — teaches the drive-to-ice kill.
  mammothMired: 'IT BROKE THROUGH THE ICE — SPEAR IT NOW WHILE IT THRASHES (+50% MEAT)',
};
// No dedicated event for the first aim — chained after the weaponReady tip.
const AIM_TIP = 'HOLD [F] OR [RMB] TO AIM — RELEASE [LMB] TO THROW';

const OBJECTIVE: Record<SessionMode, string> = {
  coop: 'MAMMOTHS ON THE ICE. Spook the herd, break the lake, butcher meat, and feed the fire before sundown.',
  versus: 'FEAST RACE. Steal the biggest hunt, feed your tribe, and let the horn judge who survives sundown.',
  daily: 'ONE DAILY HUNT. Same world for everyone: bring meat to the fire, then dare a friend to beat the saga.',
};

const KEYS_MOVE: Array<[string, string]> = [
  ['W A S D', 'MOVE'], ['SHIFT', 'SPRINT'], ['C / CTRL', 'CROUCH'], ['SPACE', 'JUMP'],
];
const KEYS_HUNT: Array<[string, string]> = [
  ['F / RMB', 'AIM'], ['LMB HOLD → RELEASE', 'THROW'], ['1 – 9 / 0', 'WEAPONS'],
  ['5', 'TORCH HERD DRIVE'], ['6', 'ROCK NOISE DRIVE'], ['0', 'BOLAS ENTANGLE'],
  ['E (HOLD)', 'BUTCHER CARCASS'], ['Q', 'FEED THE FIRE'], ['H', 'THIS GUIDE'],
];
const LEGEND: Array<[string, string]> = [
  ['MEAT', 'food cut from carcasses — butcher kills to earn it'],
  ['FEAST', 'tribe feast meter (top bar) — fills as you feed; biggest by sundown wins'],
  ['TORCH', 'held light — mammoths flee hard from it; use it to shape the drive'],
  ['ROCK', 'loud impact — throw behind a herd to make it flee the other way'],
  ['BOLAS', 'snare a runner for a short spear opening'],
  ['WELL-FED', 'feed the fire for a warm-glow buff: faster, stronger throws'],
  ['STAMINA', 'sprint fuel — stop sprinting and it returns'],
];

const CSS = `
.ph-guide{position:fixed;inset:0;z-index:890;pointer-events:none;font-family:'Avenir Next Condensed','Arial Narrow','Helvetica Neue',sans-serif;letter-spacing:.04em;color:#ddd3c0;user-select:none}
.ph-guide-card{position:absolute;top:106px;left:50%;transform:translateX(-50%);width:min(440px,calc(100vw - 48px));padding:10px 18px 12px;text-align:center;background:linear-gradient(165deg,rgba(24,28,34,.88),rgba(12,14,18,.9));border:1px solid rgba(221,211,192,.18);border-top:2px solid #b8742f;box-shadow:0 12px 30px rgba(0,0,0,.48);opacity:0;transition:opacity .65s}
.ph-guide-card.is-in{opacity:1}
.ph-guide-kicker{font-size:10px;letter-spacing:.42em;color:#8d9aa6;margin-bottom:6px}
.ph-guide-body{font-size:13px;letter-spacing:.1em;line-height:1.45}
.ph-guide-key{font-weight:700;color:#e0a35c;letter-spacing:.12em;white-space:nowrap}
.ph-guide-tip{position:absolute;left:50%;top:54%;transform:translateX(-50%);padding:6px 16px;background:rgba(12,14,18,.82);border:1px solid rgba(224,163,92,.38);font-size:12px;letter-spacing:.22em;color:#ece4d2;white-space:nowrap;opacity:0;transition:opacity .3s}
.ph-guide-tip.is-in{opacity:1}
.ph-guide-q{position:absolute;top:52px;right:22px;width:26px;height:26px;line-height:24px;text-align:center;background:rgba(10,12,15,.6);border:1px solid rgba(221,211,192,.25);color:#9aa3ab;font-size:14px;font-weight:700;pointer-events:auto;cursor:pointer}
.ph-guide-q:hover{color:#ece4d2;border-color:rgba(224,163,92,.5)}
.ph-guide-help{position:absolute;inset:0;display:grid;place-items:center;background:rgba(5,7,9,.74);pointer-events:auto}
.ph-guide-panel{width:min(640px,calc(100vw - 48px));padding:32px 40px 24px;background:linear-gradient(165deg,rgba(34,39,46,.96),rgba(20,23,28,.97));border:1px solid rgba(221,211,192,.18);outline:1px solid rgba(0,0,0,.6);outline-offset:4px;box-shadow:0 30px 80px rgba(0,0,0,.7)}
.ph-guide-h{font-size:12px;letter-spacing:.42em;color:#8d9aa6;text-align:center}
.ph-guide-obj{margin-top:10px;font-size:13px;letter-spacing:.06em;line-height:1.6;text-align:center}
.ph-guide-rule{height:2px;margin:18px auto;width:72%;background:linear-gradient(90deg,transparent,#b8742f 18%,#e0a35c 50%,#b8742f 82%,transparent)}
.ph-guide-cols{display:grid;grid-template-columns:1fr 1fr;gap:0 40px}
.ph-guide-colh{font-size:10px;letter-spacing:.32em;color:#8d9aa6;margin-bottom:7px}
.ph-guide-row{display:flex;justify-content:space-between;gap:14px;font-size:12.5px;letter-spacing:.14em;padding:3px 0;border-bottom:1px solid rgba(221,211,192,.07)}
.ph-guide-row b{color:#e0a35c;font-weight:700;letter-spacing:.1em;white-space:nowrap}
.ph-guide-row span{color:#c9bfa9;text-align:right}
.ph-guide-leg{margin-top:16px}
.ph-guide-legrow{display:flex;gap:12px;font-size:11.5px;letter-spacing:.1em;padding:2px 0;color:#9aa3ab}
.ph-guide-legrow b{flex:0 0 84px;color:#ece4d2;letter-spacing:.22em}
.ph-guide-close{margin-top:16px;text-align:center;font-size:10px;letter-spacing:.32em;color:#8d9aa6}
`;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string,
): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/** Render `text`, turning [BRACKETED] runs into ember key-cap <b> spans. */
const setRich = (n: HTMLElement, text: string): void => {
  n.textContent = '';
  for (const part of text.split(/(\[[^\]]+\])/)) {
    if (!part) continue;
    if (part.startsWith('[') && part.endsWith(']')) {
      n.append(el('b', 'ph-guide-key', part.slice(1, -1)));
    } else n.append(document.createTextNode(part));
  }
};

export class Guide {
  private readonly root = el('div', 'ph-guide');
  private readonly card = el('div', 'ph-guide-card');
  private readonly cardBody = el('div', 'ph-guide-body');
  private readonly tip = el('div', 'ph-guide-tip');
  private readonly help = el('div', 'ph-guide-help');
  private readonly helpObj = el('div', 'ph-guide-obj');
  private readonly seen = new Set<GuideEvent>();
  private readonly seenKeys = new Set<string>(); // one-shot keys for notifyOnce()
  private readonly pending: string[] = [];
  private mode: SessionMode;
  private unlocked = false; // first pointer lock seen → card + queued tips run
  private tipBusy = false;
  private cardT = 0;
  private tipHoldT = 0;
  private tipFadeT = 0;
  private suppressTipsUntil = 0;
  private readonly onLock = (): void => {
    if (!document.pointerLockElement || this.unlocked) return;
    this.unlocked = true;
    this.show();
    window.setTimeout(() => this.drainTips(), FIRST_TIP_DELAY_MS);
  };
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.code === 'KeyH' && !e.repeat) this.toggleControls();
  };

  constructor(opts: GuideOpts) {
    this.mode = opts.mode;
    if (!document.getElementById('ph-guide-style')) {
      const s = el('style');
      s.id = 'ph-guide-style';
      s.textContent = CSS;
      document.head.append(s);
    }
    this.card.style.display = 'none';
    this.card.append(el('div', 'ph-guide-kicker', 'OBJECTIVE'), this.cardBody);
    this.help.style.display = 'none';
    this.help.append(this.buildPanel());
    this.help.addEventListener('click', () => this.toggleControls());
    const q = el('div', 'ph-guide-q', '?');
    q.title = 'Controls & objective (H)';
    q.addEventListener('click', () => this.toggleControls());
    this.root.append(this.card, this.tip, this.help, q);
    document.body.append(this.root);
    document.addEventListener('pointerlockchange', this.onLock);
    window.addEventListener('keydown', this.onKey);
  }

  /** Roster may flip co-op → versus after construction (late lobby hellos). */
  setMode(mode: SessionMode): void { this.mode = mode; }

  /** Gameplay milestones → first-time tips. Each event fires at most once. */
  notify(event: GuideEvent): void {
    if (this.seen.has(event)) return;
    this.seen.add(event);
    this.queueTip(TIPS[event]);
    if (event === 'weaponReady') this.queueTip(AIM_TIP);
  }

  /** Fire arbitrary tip text once per `key` (first-minute coaching beats). The
   *  text is rendered with the same [BRACKET]→key-cap treatment as notify(). */
  notifyOnce(key: string, text: string, priority = false): void {
    if (this.seenKeys.has(key)) return;
    this.seenKeys.add(key);
    this.queueTip(text, priority);
  }

  /** True once a notifyOnce(key) tip has fired this run (queue may still be draining).
   *  Verification affordance for the first-minute harness. */
  hasNotified(key: string): boolean { return this.seenKeys.has(key); }

  /** A clip-worthy event happened. Clear stale onboarding cards/tips so the
   *  receipt and world action are readable, while allowing later contextual tips. */
  clearForClip(ms = 4200): void {
    window.clearTimeout(this.cardT);
    window.clearTimeout(this.tipHoldT);
    window.clearTimeout(this.tipFadeT);
    this.suppressTipsUntil = Date.now() + ms;
    this.pending.length = 0;
    this.tipBusy = false;
    this.card.classList.remove('is-in');
    this.card.style.display = 'none';
    this.tip.classList.remove('is-in');
    this.tip.textContent = '';
    this.help.style.display = 'none';
  }

  /** Objective card: shows for 6 s then fades. Auto-runs on first pointer lock. */
  show(): void {
    window.clearTimeout(this.cardT);
    setRich(this.cardBody, OBJECTIVE[this.mode]);
    this.card.style.display = '';
    requestAnimationFrame(() => this.card.classList.add('is-in'));
    this.cardT = window.setTimeout(() => {
      this.card.classList.remove('is-in');
      this.cardT = window.setTimeout(() => { this.card.style.display = 'none'; }, 700);
    }, CARD_MS);
  }

  toggleControls(): void {
    const open = this.help.style.display === 'none';
    if (open) setRich(this.helpObj, OBJECTIVE[this.mode]);
    this.help.style.display = open ? '' : 'none';
  }

  dispose(): void {
    document.removeEventListener('pointerlockchange', this.onLock);
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
  }

  private queueTip(text: string, priority = false): void {
    if (!priority && Date.now() < this.suppressTipsUntil) return;
    if (priority) {
      window.clearTimeout(this.cardT);
      this.card.classList.remove('is-in');
      this.card.style.display = 'none';
      this.pending.unshift(text);
      if (this.unlocked && this.tipBusy) {
        window.clearTimeout(this.tipHoldT);
        window.clearTimeout(this.tipFadeT);
        this.tipBusy = false;
      }
    } else this.pending.push(text);
    if (this.unlocked || priority) this.drainTips();
  }

  /** One tip at a time near the crosshair: 4 s in, 0.3 s fade, then the next. */
  private drainTips(): void {
    if (this.tipBusy) return;
    const text = this.pending.shift();
    if (text === undefined) return;
    this.tipBusy = true;
    setRich(this.tip, text);
    this.tip.classList.add('is-in');
    this.tipHoldT = window.setTimeout(() => {
      this.tip.classList.remove('is-in');
      this.tipFadeT = window.setTimeout(() => { this.tipBusy = false; this.drainTips(); }, 350);
    }, TIP_MS);
  }

  private buildPanel(): HTMLDivElement {
    const panel = el('div', 'ph-guide-panel');
    panel.addEventListener('click', (e) => e.stopPropagation()); // overlay bg closes
    panel.append(el('div', 'ph-guide-h', 'THE HUNTER’S GUIDE'), this.helpObj,
      el('div', 'ph-guide-rule'));
    const cols = el('div', 'ph-guide-cols');
    for (const [head, rows] of [['MOVE', KEYS_MOVE], ['HUNT', KEYS_HUNT]] as const) {
      const col = el('div');
      col.append(el('div', 'ph-guide-colh', head));
      for (const [key, what] of rows) {
        const row = el('div', 'ph-guide-row');
        row.append(el('b', undefined, key), el('span', undefined, what));
        col.append(row);
      }
      cols.append(col);
    }
    const leg = el('div', 'ph-guide-leg');
    for (const [term, what] of LEGEND) {
      const row = el('div', 'ph-guide-legrow');
      row.append(el('b', undefined, term), el('span', undefined, what));
      leg.append(row);
    }
    panel.append(cols, leg, el('div', 'ph-guide-close', 'H OR CLICK OUTSIDE — CLOSE'));
    return panel;
  }
}
