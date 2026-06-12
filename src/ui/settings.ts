// Settings overlay — ESC pause menu. Does NOT pause the sim (MP-safe): it only
// shows UI and releases pointer lock. Persists to ph-settings-v1. Owners wire the
// live values: controls read sensMul/invertY/fov, engine.setQuality, audio gain,
// blood.setReduceBlood. Self-contained: injects its own stylesheet.

import { WorldQuality } from '../world/world-quality';

const KEY = 'ph-settings-v1';

export interface PhSettings {
  sens: number; // 0.3..3 multiplier (1 = legacy 0.0022 rad/px)
  fov: number; // 60..100 deg base FOV
  invertY: boolean;
  master: number; // 0..1
  sfx: number; // 0..1
  quality: 'high' | 'low';
  reduceBlood: boolean;
  graphics: Record<string, number>;
}

const DEFAULTS: PhSettings = {
  sens: 1, fov: 72, invertY: false, master: 0.8, sfx: 1, quality: 'high', reduceBlood: false,
  graphics: {},
};

function load(): PhSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PhSettings>;
    const graphics = raw.graphics && typeof raw.graphics === 'object' ? raw.graphics : {};
    return { ...DEFAULTS, ...raw, graphics: { ...graphics } };
  } catch { return { ...DEFAULTS, graphics: {} }; }
}

export interface SettingsHooks {
  /** Lock pointer again on resume (mode passes its Input.lock). */
  relock: () => void;
  setQuality?: (q: 'high' | 'low') => void;
  setMasterVolume?: (v: number) => void;
  setSfxVolume?: (v: number) => void;
  setFov?: (deg: number) => void;
  setReduceBlood?: (on: boolean) => void;
  quitMatch?: () => void;
}

/**
 * Pause/settings overlay. Construct once per game boot; call attach() to bind ESC.
 * Live values are read every frame by their owners via the getters below.
 */
export class Settings {
  private s = load();
  private root: HTMLElement;
  private open = false;

  constructor(private hooks: SettingsHooks) {
    injectStyle();
    WorldQuality.restore(this.s.graphics);
    this.root = this.build();
    document.body.append(this.root);
    // push initial values to owners (so a persisted choice applies at boot)
    this.hooks.setQuality?.(this.s.quality);
    this.hooks.setMasterVolume?.(this.s.master);
    this.hooks.setSfxVolume?.(this.s.sfx);
    this.hooks.setFov?.(this.s.fov);
    this.hooks.setReduceBlood?.(this.s.reduceBlood);
  }

  // ---- live values read by controls/main each frame ----
  /** Mouse look multiplier: controls.ts does `mdx * 0.0022 * sensMul`. */
  get sensMul(): number { return this.s.sens; }
  get invertY(): boolean { return this.s.invertY; }
  get fov(): number { return this.s.fov; }
  get reduceBlood(): boolean { return this.s.reduceBlood; }
  get isOpen(): boolean { return this.open; }

  /** Bind ESC to toggle. Call once after construction. */
  attach(): void {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') { e.preventDefault(); this.toggle(); }
    });
    // Re-opening pause when pointer lock drops mid-game is the user's intent.
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && !this.open && this.everLocked) this.show();
    });
  }

  private everLocked = false;
  noteLocked(): void { this.everLocked = true; }

  toggle(): void { this.open ? this.hide() : this.show(); }

  show(): void {
    this.open = true;
    this.root.style.display = '';
    if (document.pointerLockElement) document.exitPointerLock();
  }

  hide(): void {
    this.open = false;
    this.root.style.display = 'none';
    this.hooks.relock();
  }

  private quitMatch(): void {
    this.hooks.quitMatch?.() ?? location.reload();
  }

  private persist(): void { localStorage.setItem(KEY, JSON.stringify(this.s)); }

  // ---- DOM ----
  private build(): HTMLElement {
    const root = div('ph-set-overlay');
    root.style.display = 'none';
    const panel = div('ph-set-panel');
    panel.append(h('SETTINGS'));
    const topActions = div('ph-set-top-actions');
    topActions.append(btn('RESUME', () => this.hide(), 'ph-set-resume is-top'));
    panel.append(topActions);
    panel.append(this.slider('Mouse Sensitivity', this.s.sens, 0.3, 3, 0.05,
      (v) => { this.s.sens = v; }, (v) => `${v.toFixed(2)}x`));
    panel.append(this.slider('Field of View', this.s.fov, 60, 100, 1,
      (v) => { this.s.fov = v; this.hooks.setFov?.(v); }, (v) => `${v | 0}°`));
    panel.append(this.toggleRow('Invert Y', this.s.invertY, (v) => { this.s.invertY = v; }));
    panel.append(this.slider('Master Volume', this.s.master, 0, 1, 0.05,
      (v) => { this.s.master = v; this.hooks.setMasterVolume?.(v); }, pct));
    panel.append(this.slider('SFX Volume', this.s.sfx, 0, 1, 0.05,
      (v) => { this.s.sfx = v; this.hooks.setSfxVolume?.(v); }, pct));
    panel.append(this.toggleRow('High Quality', this.s.quality === 'high',
      (v) => { this.s.quality = v ? 'high' : 'low'; this.hooks.setQuality?.(this.s.quality); }));
    panel.append(this.toggleRow('Reduce Blood', this.s.reduceBlood,
      (v) => { this.s.reduceBlood = v; this.hooks.setReduceBlood?.(v); }));
    panel.append(this.buildGraphicsSection());
    panel.append(btn('QUIT MATCH', () => this.quitMatch(), 'ph-set-quit'));
    root.append(panel);
    return root;
  }

  private buildGraphicsSection(): HTMLElement {
    const section = div('ph-set-section');
    const heading = div('ph-set-section-title');
    heading.textContent = 'GRAPHICS';
    section.append(heading);

    const fmt = (ctrlStep = 0.01) => (v: number): string => {
      if (ctrlStep >= 1) return String(Math.round(v));
      if (ctrlStep >= 0.1) return v.toFixed(1);
      return v.toFixed(2);
    };

    for (const ctrl of WorldQuality.list()) {
      if (ctrl.kind === 'toggle') {
        section.append(this.toggleRow(ctrl.label, ctrl.get() !== 0, (v) => {
          const num = v ? 1 : 0;
          ctrl.set(num);
          this.s.graphics[ctrl.key] = num;
        }));
      } else {
        const step = ctrl.step ?? 0.01;
        section.append(this.slider(ctrl.label, ctrl.get(), ctrl.min ?? 0, ctrl.max ?? 1, step, (v) => {
          ctrl.set(v);
          this.s.graphics[ctrl.key] = v;
        }, fmt(step)));
      }
    }
    return section;
  }

  private slider(
    label: string, init: number, min: number, max: number, step: number,
    onChange: (v: number) => void, fmt: (v: number) => string,
  ): HTMLElement {
    const row = div('ph-set-row');
    const lab = div('ph-set-label'); lab.textContent = label;
    const val = div('ph-set-val'); val.textContent = fmt(init);
    const top = div('ph-set-rowtop'); top.append(lab, val);
    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'ph-set-range';
    input.min = String(min); input.max = String(max); input.step = String(step);
    input.value = String(init);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      val.textContent = fmt(v);
      onChange(v);
      this.persist();
    });
    row.append(top, input);
    return row;
  }

  private toggleRow(label: string, init: boolean, onChange: (v: boolean) => void): HTMLElement {
    const row = div('ph-set-row ph-set-toggle');
    const lab = div('ph-set-label'); lab.textContent = label;
    const box = document.createElement('button');
    box.className = `ph-set-switch${init ? ' is-on' : ''}`;
    box.textContent = init ? 'ON' : 'OFF';
    box.addEventListener('click', () => {
      const v = !box.classList.contains('is-on');
      box.classList.toggle('is-on', v);
      box.textContent = v ? 'ON' : 'OFF';
      onChange(v);
      this.persist();
    });
    row.append(lab, box);
    return row;
  }
}

// ---- tiny DOM helpers + scoped stylesheet ----
const pct = (v: number): string => `${Math.round(v * 100)}%`;
function div(cls: string): HTMLElement { const d = document.createElement('div'); d.className = cls; return d; }
function h(text: string): HTMLElement { const e = div('ph-set-title'); e.textContent = text; return e; }
function btn(text: string, on: () => void, cls = 'ph-set-resume'): HTMLElement {
  const b = document.createElement('button'); b.className = cls; b.textContent = text;
  b.addEventListener('click', on); return b;
}

let styled = false;
function injectStyle(): void {
  if (styled) return; styled = true;
  const s = document.createElement('style');
  s.textContent = `
.ph-set-overlay{position:fixed;inset:0;z-index:2000;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(ellipse at 50% 42%,rgba(0,0,0,.55),rgba(0,0,0,.82));
  font-family:'Avenir Next Condensed','Arial Narrow','Helvetica Neue',sans-serif;color:#e8e2d4;}
.ph-set-panel{width:380px;max-width:92vw;padding:28px 30px 22px;border-radius:6px;
  background:linear-gradient(168deg,rgba(26,30,35,.96),rgba(20,23,26,.98));
  border:1px solid rgba(232,226,212,.16);outline:1px solid rgba(0,0,0,.6);
  box-shadow:0 30px 80px rgba(0,0,0,.7);}
.ph-set-title{font-size:24px;letter-spacing:.18em;font-weight:700;text-align:center;margin-bottom:20px;
  text-shadow:0 2px 0 #14171a,0 0 34px rgba(201,111,46,.28);}
.ph-set-top-actions{margin:-6px 0 18px;}
.ph-set-row{margin-bottom:16px;}
.ph-set-rowtop{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px;}
.ph-set-label{font-size:13px;letter-spacing:.1em;text-transform:uppercase;opacity:.9;}
.ph-set-val{font-size:13px;color:#e0a35a;font-variant-numeric:tabular-nums;}
.ph-set-range{width:100%;accent-color:#c96f2e;height:4px;cursor:pointer;}
.ph-set-toggle{display:flex;justify-content:space-between;align-items:center;}
.ph-set-switch{min-width:52px;padding:5px 10px;font-size:12px;letter-spacing:.1em;cursor:pointer;
  background:rgba(10,12,15,.82);color:#9aa3a8;border:1px solid rgba(232,226,212,.22);border-radius:4px;}
.ph-set-switch.is-on{color:#14171a;background:#c96f2e;border-color:#c96f2e;font-weight:700;}
.ph-set-section{margin-top:20px;border-top:1px solid rgba(232,226,212,.12);padding-top:12px;}
.ph-set-section-title{font-size:11px;letter-spacing:.18em;text-transform:uppercase;opacity:.5;margin-bottom:10px;}
.ph-set-resume{width:100%;margin-top:10px;padding:11px;font-size:15px;letter-spacing:.14em;font-weight:700;cursor:pointer;
  color:#14171a;background:#c96f2e;border:none;border-radius:5px;text-transform:uppercase;}
.ph-set-resume.is-top{margin-top:0;}
.ph-set-resume:hover{background:#e0a35a;}
.ph-set-quit{width:100%;margin-top:14px;padding:10px;font-size:13px;letter-spacing:.16em;font-weight:700;cursor:pointer;
  color:#e8e2d4;background:rgba(10,12,15,.62);border:1px solid rgba(232,226,212,.24);border-radius:5px;text-transform:uppercase;}
.ph-set-quit:hover{color:#fff;background:rgba(93,32,25,.72);border-color:rgba(217,119,79,.7);}`;
  document.head.append(s);
}
