// In-game HUD — stone & bone, matches lobby.css palette. Self-injects its own
// <style> (no css file). Pointer-events none except the round-end overlay.

import type { HuntSession, RoundResult, SessionSnapshot } from '../game/session';
import type { Species } from '../net/protocol';
import { SPECIES_LADDER } from '../game/species-ladder';
import { registerWeaponHud } from '../player/weapons';
import type { ReticleState, WeaponHudSink, WeaponHudState } from '../player/weapons';

const PTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const CELL = 34; // px per 45° of compass tape
const COMPASS_W = 170;

const CSS = `
.ph-hud{position:fixed;inset:0;z-index:900;pointer-events:none;font-family:'Avenir Next Condensed','Arial Narrow','Helvetica Neue',sans-serif;letter-spacing:.04em;color:#ddd3c0;user-select:none}
.ph-hud-label{font-size:10px;letter-spacing:.32em;color:#8d9aa6;margin-bottom:3px}
.ph-hud-vitals{position:absolute;left:22px;bottom:20px;width:230px}
.ph-hud-bar{position:relative;height:13px;background:rgba(10,12,15,.75);border:1px solid rgba(221,211,192,.22);box-shadow:inset 0 2px 6px rgba(0,0,0,.6);margin-bottom:8px}
.ph-hud-fill{position:absolute;top:1px;bottom:1px;left:1px;width:100%;transition:width 160ms ease-out}
.ph-hud-hp .ph-hud-fill{background:linear-gradient(180deg,#a03a2a,#641f12)}
.ph-hud-st .ph-hud-fill{background:linear-gradient(180deg,#e0a35c,#9c6526)}
.ph-hud-gear{position:absolute;right:22px;bottom:20px;text-align:right}
.ph-hud-pips{margin-bottom:10px}
.ph-hud-pip{display:inline-block;width:4px;height:24px;margin-left:8px;background:#3a4149;transform:rotate(14deg);clip-path:polygon(50% 0,100% 16%,72% 16%,72% 100%,28% 100%,28% 16%,0 16%)}
.ph-hud-pip.is-on{background:linear-gradient(180deg,#e0a35c 0 22%,#8a7a5c 22% 100%)}
.ph-hud-meat{font-size:21px;font-weight:700;letter-spacing:.12em;color:#ece4d2;text-shadow:0 2px 6px rgba(0,0,0,.8)}
.ph-hud-top{position:absolute;top:16px;left:50%;transform:translateX(-50%);width:340px;text-align:center}
.ph-hud-hunger{position:relative;height:16px;background:rgba(10,12,15,.75);border:1px solid rgba(221,211,192,.25);box-shadow:inset 0 2px 8px rgba(0,0,0,.65)}
.ph-hud-hunger .ph-hud-fill{background:repeating-linear-gradient(90deg,#ece4d2 0 13px,#cfc4ab 13px 15px,#e6dcc7 15px 17px);box-shadow:inset 0 -5px 8px rgba(120,100,70,.45)}
.ph-hud-hunger.is-tier{border-color:rgba(184,116,47,.7);box-shadow:inset 0 2px 8px rgba(0,0,0,.65),0 0 12px rgba(184,116,47,.55)}
.ph-hud-hunger.is-tier .ph-hud-fill{box-shadow:inset 0 -5px 8px rgba(184,116,47,.6)}
@keyframes phPulse{50%{opacity:.55}}
.ph-hud-wellfed{margin-top:6px;display:inline-block;padding:3px 12px;font-size:11px;letter-spacing:.26em;color:#1a1208;font-weight:700;background:linear-gradient(180deg,#e0a35c,#b8742f);border:1px solid #f0c889;box-shadow:0 0 14px rgba(224,163,92,.6);opacity:0;transition:opacity .3s}
.ph-hud-wellfed.is-on{opacity:1}
.ph-hud-timer{margin-top:5px;font-size:19px;font-weight:700;letter-spacing:.3em;color:#ece4d2;text-shadow:0 2px 8px rgba(0,0,0,.8)}
.ph-hud-compass{position:absolute;top:18px;right:22px;width:${COMPASS_W}px;height:24px;overflow:hidden;background:rgba(10,12,15,.6);border:1px solid rgba(221,211,192,.18)}
.ph-hud-tape{position:absolute;top:0;left:0;height:100%;white-space:nowrap;will-change:transform}
.ph-hud-pt{display:inline-block;width:${CELL}px;text-align:center;line-height:24px;font-size:11px;letter-spacing:.18em;color:#9aa3ab}
.ph-hud-pt.is-card{color:#ece4d2;font-weight:700}
.ph-hud-tick{position:absolute;left:50%;top:0;width:1px;height:100%;background:#e0a35c}
.ph-hud-mark{position:absolute;top:8px;width:7px;height:7px;background:#c97e3a;border:1px solid rgba(20,14,8,.8);transform:translateX(-50%) rotate(45deg);box-shadow:0 0 6px rgba(224,163,92,.55);pointer-events:none}
/* range readout under the compass — bone/ochre, fades when not facing the herd */
.ph-hud-range{position:absolute;top:46px;right:22px;width:${COMPASS_W}px;text-align:center;font-size:11px;font-weight:700;letter-spacing:.18em;color:#e0a35c;text-shadow:0 1px 4px rgba(0,0,0,.85);opacity:0;transition:opacity .35s;pointer-events:none}
.ph-hud-range.is-on{opacity:.92}
.ph-hud-prompt{position:absolute;left:50%;top:58%;transform:translateX(-50%);min-width:220px;text-align:center;font-size:15px;letter-spacing:.3em;color:#ece4d2;text-shadow:0 2px 8px rgba(0,0,0,.85)}
.ph-hud-promptbar{height:2px;margin:7px auto 0;width:0%;background:#e0a35c}
.ph-hud-toasts{position:absolute;top:84px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px}
.ph-hud-toast{padding:7px 18px;background:rgba(15,18,22,.85);border:1px solid rgba(224,163,92,.4);font-size:13px;letter-spacing:.28em;color:#ece4d2;opacity:0;transition:opacity .25s}
.ph-hud-toast.is-in{opacity:1}
.ph-hud-burst{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%) scale(.92);min-width:min(520px,calc(100vw - 42px));text-align:center;padding:16px 28px;background:linear-gradient(180deg,rgba(38,24,12,.82),rgba(12,14,17,.7));border-top:2px solid #e0a35c;border-bottom:2px solid #b8742f;box-shadow:0 18px 60px rgba(0,0,0,.55),0 0 26px rgba(224,163,92,.3);opacity:0;transition:opacity .16s,transform .16s}
.ph-hud-burst.is-in{opacity:1;transform:translate(-50%,-50%) scale(1)}
.ph-hud-burst b{display:block;font-size:clamp(25px,4vw,44px);line-height:.95;letter-spacing:.18em;color:#f4e4be;text-shadow:0 2px 0 #1a1208,0 0 18px rgba(224,163,92,.35)}
.ph-hud-burst span{display:block;margin-top:7px;font-size:12px;letter-spacing:.32em;color:#e0a35c}
.ph-hud-feed{position:absolute;top:54px;left:22px;display:flex;flex-direction:column;gap:4px;max-width:300px}
.ph-hud-kill{font-size:12px;letter-spacing:.16em;color:#c9bfa9;background:rgba(10,12,15,.55);border-left:2px solid #b8742f;padding:4px 10px;transition:opacity .6s}
.ph-hud-saga{position:absolute;left:22px;top:154px;width:min(330px,calc(100vw - 44px));padding:10px 13px 11px;background:linear-gradient(160deg,rgba(30,24,17,.86),rgba(10,12,15,.74));border:1px solid rgba(224,163,92,.34);border-left:3px solid #e0a35c;box-shadow:0 14px 38px rgba(0,0,0,.42),inset 0 0 24px rgba(184,116,47,.08);opacity:0;transform:translateX(-8px);transition:opacity .22s,transform .22s;pointer-events:none}
.ph-hud-saga.is-on{opacity:1;transform:translateX(0)}
.ph-hud-saga-k{font-size:9px;letter-spacing:.42em;color:#8d9aa6}
.ph-hud-saga-t{margin-top:3px;font-size:16px;font-weight:800;letter-spacing:.22em;color:#f4e4be;text-shadow:0 2px 8px rgba(0,0,0,.82)}
.ph-hud-saga-b{margin-top:3px;font-size:11px;letter-spacing:.14em;line-height:1.35;color:#e0a35c}
.ph-hud-clip{position:absolute;left:22px;top:252px;width:min(330px,calc(100vw - 44px));padding:9px 12px 10px;background:linear-gradient(160deg,rgba(7,9,12,.83),rgba(32,22,13,.76));border:1px solid rgba(232,223,200,.18);border-left:3px solid #f4e4be;box-shadow:0 16px 40px rgba(0,0,0,.36),inset 0 0 22px rgba(224,163,92,.08);opacity:0;transform:translateX(-8px);transition:opacity .22s,transform .22s;pointer-events:none}
.ph-hud-clip.is-on{opacity:1;transform:translateX(0)}
.ph-hud-clip-k{font-size:9px;letter-spacing:.42em;color:#e0a35c}
.ph-hud-clip-t{margin-top:3px;font-size:14px;font-weight:800;letter-spacing:.2em;color:#f4e4be;text-shadow:0 2px 8px rgba(0,0,0,.82)}
.ph-hud-clip-b{margin-top:3px;font-size:10px;letter-spacing:.13em;line-height:1.35;color:#cfc4ab}
.ph-hud-vignette{position:absolute;inset:0;background:radial-gradient(ellipse at center,transparent 42%,rgba(140,22,10,.6));opacity:0;transition:opacity .55s}
.ph-hud-vignette.is-hit{opacity:1;transition:opacity .05s}
.ph-hud-vignette.is-pulse{opacity:calc(var(--pulse,0.5)*.85);background:radial-gradient(ellipse at center,transparent 52%,rgba(170,18,8,.7));transition:opacity .09s}
.ph-hud-cross{position:absolute;left:50%;top:50%;width:14px;height:14px;transform:translate(-50%,-50%);opacity:0;transition:opacity .12s,transform .12s}
.ph-hud-cross::before,.ph-hud-cross::after{content:'';position:absolute;left:50%;top:50%;background:#ece4d2;box-shadow:0 0 4px rgba(0,0,0,.9)}
.ph-hud-cross::before{width:2px;height:14px;transform:translate(-50%,-50%)}
.ph-hud-cross::after{width:14px;height:2px;transform:translate(-50%,-50%)}
/* reticle states (playtest #5): faint dot when locked, tighter on aim, warn when empty.
   Additive — independent of the hitmarker flash (is-mark/is-head/is-kill). */
.ph-hud-cross.is-ret{opacity:.32}
.ph-hud-cross.is-ret-aim{opacity:.92;transform:translate(-50%,-50%) scale(.62)}
.ph-hud-cross.is-ret-draw::before,.ph-hud-cross.is-ret-draw::after{background:#e9c14a}
.ph-hud-cross.is-ret-empty{opacity:.85}
.ph-hud-cross.is-ret-empty::before,.ph-hud-cross.is-ret-empty::after{background:#d9774f}
.ph-hud-cross.is-mark{opacity:1;transform:translate(-50%,-50%) scale(1.35)}
.ph-hud-cross.is-head::before,.ph-hud-cross.is-head::after{background:#e9c14a}
.ph-hud-cross.is-kill{transform:translate(-50%,-50%) scale(1.7)}
.ph-hud-cross.is-kill::before,.ph-hud-cross.is-kill::after{background:#e23a22}
/* bow draw ring — grows with drawPhase around the reticle */
.ph-hud-draw{position:absolute;left:50%;top:50%;width:46px;height:46px;border:2px solid #e9c14a;border-radius:50%;transform:translate(-50%,-50%) scale(.4);opacity:0;pointer-events:none}
.ph-hud-draw.is-on{opacity:.8}
/* equipped weapon name + ammo, above the right-hand gear stack */
.ph-hud-weap{position:absolute;right:22px;bottom:96px;text-align:right}
.ph-hud-wname{font-size:15px;font-weight:700;letter-spacing:.2em;color:#ece4d2;text-shadow:0 2px 6px rgba(0,0,0,.8)}
.ph-hud-wammo{margin-top:5px;min-height:22px;display:flex;justify-content:flex-end;align-items:center;gap:7px}
.ph-hud-apip{width:4px;height:20px;background:#3a4149;transform:rotate(14deg);clip-path:polygon(50% 0,100% 16%,72% 16%,72% 100%,28% 100%,28% 16%,0 16%)}
.ph-hud-apip.is-on{background:linear-gradient(180deg,#e0a35c 0 22%,#8a7a5c 22% 100%)}
.ph-hud-ainf{font-size:20px;font-weight:700;color:#e0a35c;letter-spacing:.1em}
.ph-hud-amelee{font-size:11px;letter-spacing:.24em;color:#c9bfa9}
/* weapon-switch name flash, centre-low */
.ph-hud-wflash{position:absolute;left:50%;top:62%;transform:translateX(-50%);font-size:20px;font-weight:700;letter-spacing:.34em;color:#e0a35c;text-shadow:0 2px 10px rgba(0,0,0,.9);opacity:0;transition:opacity .14s}
.ph-hud-wflash.is-on{opacity:1}
.ph-hud-overlay{position:absolute;inset:0;display:grid;place-items:center;text-align:center}
.ph-hud-death{background:radial-gradient(ellipse at center,rgba(40,10,6,.5),rgba(5,4,4,.86))}
.ph-hud-kicker{font-size:12px;letter-spacing:.42em;color:#8d9aa6;margin-bottom:10px}
.ph-hud-title{margin:0;font-size:clamp(34px,6vw,52px);line-height:.95;font-weight:700;letter-spacing:.06em;color:#ece4d2;text-shadow:0 2px 0 #1a1410,0 6px 18px rgba(0,0,0,.8)}
.ph-hud-title.is-lose{color:#d9774f}
.ph-hud-sub{margin-top:14px;font-size:13px;letter-spacing:.3em;color:#9aa3ab}
.ph-hud-end{background:rgba(5,7,9,.78);pointer-events:auto}
.ph-hud-panel{width:min(560px,calc(100vw - 48px));padding:38px 40px 30px;background:linear-gradient(165deg,rgba(34,39,46,.95),rgba(20,23,28,.96));border:1px solid rgba(221,211,192,.18);outline:1px solid rgba(0,0,0,.6);outline-offset:4px;box-shadow:0 30px 80px rgba(0,0,0,.7)}
.ph-hud-rule{height:2px;margin:18px auto;width:72%;background:linear-gradient(90deg,transparent,#b8742f 18%,#e0a35c 50%,#b8742f 82%,transparent)}
.ph-hud-score{display:flex;justify-content:space-between;max-width:340px;margin:6px auto;font-size:15px;letter-spacing:.18em}
.ph-hud-score b{color:#e0a35c;font-weight:700}
.ph-hud-btn{margin-top:24px;padding:13px 26px;background:linear-gradient(180deg,#b8742f,#8f5520);border:1px solid #e0a35c;color:#1a1208;font:inherit;font-size:15px;font-weight:600;letter-spacing:.22em;cursor:pointer}
.ph-hud-btn:hover{background:linear-gradient(180deg,#d18a3e,#a06226)}
`;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string,
): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const bar = (cls: string, label: string): [HTMLDivElement, HTMLDivElement] => {
  const wrap = el('div');
  wrap.append(el('div', 'ph-hud-label', label));
  const b = el('div', `ph-hud-bar ${cls}`);
  const fill = el('div', 'ph-hud-fill');
  b.append(fill);
  wrap.append(b);
  return [wrap, fill];
};

const fmtTime = (t: number): string =>
  `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export class HUD implements WeaponHudSink {
  private readonly root = el('div', 'ph-hud');
  private readonly hpFill: HTMLDivElement;
  private readonly stFill: HTMLDivElement;
  private readonly hungerWrap: HTMLDivElement;
  private readonly hungerFill: HTMLDivElement;
  private readonly timer: HTMLDivElement;
  private readonly wellFed: HTMLDivElement; // WELL-FED buff pill (feast flip)
  private readonly pips: HTMLSpanElement[] = [];
  private readonly meat: HTMLDivElement;
  private readonly tape: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly promptText: HTMLDivElement;
  private readonly promptBar: HTMLDivElement;
  private readonly toasts: HTMLDivElement;
  private readonly killFeed: HTMLDivElement;
  private readonly sagaEl: HTMLDivElement;
  private readonly sagaTitle: HTMLDivElement;
  private readonly sagaBody: HTMLDivElement;
  private readonly clipEl: HTMLDivElement;
  private readonly clipTitle: HTMLDivElement;
  private readonly clipBody: HTMLDivElement;
  private readonly vignette: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private readonly drawRing: HTMLDivElement;
  private readonly weapEl: HTMLDivElement; // equipped weapon name + ammo block
  private readonly weapName: HTMLDivElement;
  private readonly weapAmmo: HTMLDivElement;
  private readonly weapFlash: HTMLDivElement;
  private readonly ammoPips: HTMLSpanElement[] = []; // per-weapon ammo pips (≠ spear pips)
  private readonly death: HTMLDivElement;
  private readonly deathSub: HTMLDivElement;
  private readonly topEl: HTMLDivElement;
  private readonly gearEl: HTMLDivElement;
  private readonly compassEl: HTMLDivElement;
  private readonly rangeEl: HTMLDivElement; // distance-to-herd readout under compass
  private readonly marks: HTMLDivElement[] = []; // compass animal-cluster pips
  private headingDeg = 0; // last setCompass heading, for marker placement

  constructor() {
    if (!document.getElementById('ph-hud-style')) {
      const s = el('style');
      s.id = 'ph-hud-style';
      s.textContent = CSS;
      document.head.append(s);
    }
    const vitals = el('div', 'ph-hud-vitals');
    const [hpWrap, hpFill] = bar('ph-hud-hp', 'HEALTH');
    const [stWrap, stFill] = bar('ph-hud-st', 'STAMINA');
    this.hpFill = hpFill;
    this.stFill = stFill;
    vitals.append(hpWrap, stWrap);

    const gear = el('div', 'ph-hud-gear');
    const pipRow = el('div', 'ph-hud-pips');
    for (let i = 0; i < 3; i++) {
      const p = el('span', 'ph-hud-pip is-on');
      this.pips.push(p);
      pipRow.append(p);
    }
    this.meat = el('div', 'ph-hud-meat', 'MEAT × 0');
    gear.append(el('div', 'ph-hud-label', 'SPEARS'), pipRow, this.meat);

    const top = el('div', 'ph-hud-top');
    this.topEl = top;
    this.gearEl = gear;
    top.append(el('div', 'ph-hud-label', 'TRIBE FEAST'));
    this.hungerWrap = el('div', 'ph-hud-hunger');
    this.hungerFill = el('div', 'ph-hud-fill');
    this.hungerWrap.append(this.hungerFill);
    this.timer = el('div', 'ph-hud-timer', '12:00');
    this.wellFed = el('div', 'ph-hud-wellfed', 'WELL-FED');
    top.append(this.hungerWrap, this.timer, this.wellFed);

    const compass = el('div', 'ph-hud-compass');
    this.compassEl = compass;
    this.tape = el('div', 'ph-hud-tape');
    for (let i = 0; i < 24; i++) {
      const label = PTS[i % 8];
      this.tape.append(el('span', `ph-hud-pt${label.length === 1 ? ' is-card' : ''}`, label));
    }
    compass.append(this.tape, el('div', 'ph-hud-tick'));
    this.rangeEl = el('div', 'ph-hud-range');

    this.promptEl = el('div', 'ph-hud-prompt');
    this.promptText = el('div');
    this.promptBar = el('div', 'ph-hud-promptbar');
    this.promptEl.append(this.promptText, this.promptBar);
    this.promptEl.style.display = 'none';

    this.toasts = el('div', 'ph-hud-toasts');
    this.killFeed = el('div', 'ph-hud-feed');
    this.sagaEl = el('div', 'ph-hud-saga');
    this.sagaEl.append(el('div', 'ph-hud-saga-k', 'SAGA MOMENT'));
    this.sagaTitle = el('div', 'ph-hud-saga-t');
    this.sagaBody = el('div', 'ph-hud-saga-b');
    this.sagaEl.append(this.sagaTitle, this.sagaBody);
    this.clipEl = el('div', 'ph-hud-clip');
    this.clipEl.append(el('div', 'ph-hud-clip-k', 'CLIP RECEIPT'));
    this.clipTitle = el('div', 'ph-hud-clip-t');
    this.clipBody = el('div', 'ph-hud-clip-b');
    this.clipEl.append(this.clipTitle, this.clipBody);
    this.vignette = el('div', 'ph-hud-vignette');
    this.crosshair = el('div', 'ph-hud-cross');
    this.drawRing = el('div', 'ph-hud-draw');

    // Equipped weapon name + truthful ammo (pips / ∞ / melee glyph).
    this.weapEl = el('div', 'ph-hud-weap');
    this.weapName = el('div', 'ph-hud-wname', 'SPEAR');
    this.weapAmmo = el('div', 'ph-hud-wammo');
    this.weapEl.append(this.weapName, this.weapAmmo);
    this.weapEl.style.display = 'none'; // shown once a weapon is bound
    this.weapFlash = el('div', 'ph-hud-wflash');

    this.death = el('div', 'ph-hud-overlay ph-hud-death');
    this.death.style.display = 'none';
    const dp = el('div');
    dp.append(el('div', 'ph-hud-kicker', 'BACK TO THE FIRE'));
    dp.append(el('h1', 'ph-hud-title is-lose', 'YOU RISE AGAIN'));
    this.deathSub = el('div', 'ph-hud-sub', 'RESPAWNING AT CAMP…');
    dp.append(this.deathSub);
    this.death.append(dp);

    this.root.append(vitals, gear, top, compass, this.rangeEl, this.promptEl, this.toasts,
      this.killFeed, this.sagaEl, this.clipEl, this.vignette, this.crosshair, this.drawRing,
      this.weapEl, this.weapFlash, this.death);
    document.body.append(this.root);
    registerWeaponHud(this); // any WeaponSystem built after this auto-binds its weapon read
  }

  /** Mirrors session state every tick; shows/hides the death overlay. */
  bind(session: HuntSession): void {
    session.on('update', (s) => this.apply(s));
    session.on('death', () => { this.death.style.display = ''; this.flashDamage(); });
    session.on('respawn', () => { this.death.style.display = 'none'; });
  }

  private apply(s: SessionSnapshot): void {
    this.hpFill.style.width = `${s.hp}%`;
    this.stFill.style.width = `${s.stamina}%`;
    this.hungerFill.style.width = `${s.hunger}%`; // hunger = feast alias (fills L→R)
    // FEAST FLIP: empty is the START, not danger. Warm amber tier-glow instead of a red alarm.
    this.hungerWrap.classList.toggle('is-tier', s.feastTier.tier >= 1);
    this.setWellFed(s.wellFed, s.wellFedT);
    this.timer.textContent = fmtTime(s.timeLeft);
    this.meat.textContent = `MEAT × ${s.meat}`;
    this.pips.forEach((p, i) => p.classList.toggle('is-on', i < s.spears));
    this.promptBar.style.width = `${Math.round(s.butcherProgress * 100)}%`;
    if (s.dead) this.deathSub.textContent = `RESPAWNING AT CAMP — ${Math.ceil(s.respawnIn)}`;
  }

  /** yaw in radians, three.js convention (0 faces −Z = north, +yaw turns left). */
  setCompass(yaw: number): void {
    const deg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
    this.headingDeg = deg;
    const x = COMPASS_W / 2 - (8 + deg / 45) * CELL - CELL / 2;
    this.tape.style.transform = `translateX(${x.toFixed(1)}px)`;
  }

  /** Animal-cluster pips on the compass tape. Bearings in degrees (0 = north).
   *  Call every frame after setCompass; pips off-tape are hidden. */
  setMarkers(bearingsDeg: number[]): void {
    while (this.marks.length < bearingsDeg.length) {
      const m = el('div', 'ph-hud-mark');
      this.marks.push(m);
      this.compassEl.append(m);
    }
    for (let i = 0; i < this.marks.length; i++) {
      const m = this.marks[i];
      if (i >= bearingsDeg.length) { m.style.display = 'none'; continue; }
      const delta = ((bearingsDeg[i] - this.headingDeg + 540) % 360) - 180;
      const x = COMPASS_W / 2 + (delta / 45) * CELL;
      if (x < 5 || x > COMPASS_W - 5) { m.style.display = 'none'; continue; }
      m.style.display = '';
      m.style.left = `${x.toFixed(1)}px`;
    }
  }

  /** Distance-to-herd readout under the compass (e.g. "MAMMOTHS · 140M").
   *  Pass null when not facing a living cluster — the line fades out. */
  setRange(text: string | null): void {
    if (text) this.rangeEl.textContent = text;
    this.rangeEl.classList.toggle('is-on', !!text);
  }

  /** WELL-FED buff pill (feast flip). `t` = seconds remaining (drives a fade tail). */
  setWellFed(on: boolean, t = 0): void {
    this.wellFed.classList.toggle('is-on', on);
    this.wellFed.style.opacity = on ? String(Math.min(1, 0.45 + t / 12)) : '';
  }

  /** Evolution mode drives vitals directly (no HuntSession bound). 0-100 each. */
  setVitals(hp: number, stamina: number): void {
    this.hpFill.style.width = `${Math.max(0, Math.min(100, hp))}%`;
    this.stFill.style.width = `${Math.max(0, Math.min(100, stamina))}%`;
  }

  /** Hide hunt-only chrome (hunger/timer + spears/meat) for evolution mode. */
  showHuntChrome(show: boolean): void {
    this.topEl.style.display = show ? '' : 'none';
    this.gearEl.style.display = show ? '' : 'none';
  }

  /** Direct death-overlay control for modes without a bound HuntSession. */
  setDeathVisible(v: boolean, sub?: string): void {
    this.death.style.display = v ? '' : 'none';
    if (sub) this.deathSub.textContent = sub;
    if (v) this.flashDamage();
  }

  prompt(text: string | null): void {
    this.promptEl.style.display = text ? '' : 'none';
    if (text) this.promptText.textContent = text;
  }

  toast(text: string, ms = 2600): void {
    const t = el('div', 'ph-hud-toast', text);
    this.toasts.append(t);
    requestAnimationFrame(() => t.classList.add('is-in'));
    window.setTimeout(() => {
      t.classList.remove('is-in');
      window.setTimeout(() => t.remove(), 300);
    }, ms);
  }

  /** Kill feed, top-left. Newest on top, max 5, fades after 6s. */
  addKill(text: string): void {
    const k = el('div', 'ph-hud-kill', text);
    this.killFeed.prepend(k);
    while (this.killFeed.children.length > 5) this.killFeed.lastChild?.remove();
    window.setTimeout(() => { k.style.opacity = '0'; window.setTimeout(() => k.remove(), 700); }, 6000);
  }

  /** Center-screen kill celebration for spectacle beats; independent of the feed. */
  killBurst(title: string, sub = 'THE TRIBE ROARS'): void {
    const b = el('div', 'ph-hud-burst');
    b.append(el('b', undefined, title), el('span', undefined, sub));
    this.root.append(b);
    requestAnimationFrame(() => b.classList.add('is-in'));
    window.setTimeout(() => {
      b.classList.remove('is-in');
      window.setTimeout(() => b.remove(), 260);
    }, 1250);
  }

  private sagaT?: number;
  /** Persistent in-run brag line: keeps big events readable after the toast fades. */
  sagaMoment(title: string, body: string, ms = 5200): void {
    this.sagaTitle.textContent = title;
    this.sagaBody.textContent = body;
    this.sagaEl.classList.add('is-on');
    window.clearTimeout(this.sagaT);
    this.sagaT = window.setTimeout(() => this.sagaEl.classList.remove('is-on'), ms);
  }

  private clipT?: number;
  /** Longer-lived first-person receipt for moments worth clipping or sharing. */
  clipMoment(title: string, body: string, ms = 14000): void {
    this.clipTitle.textContent = title;
    this.clipBody.textContent = body;
    this.clipEl.classList.add('is-on');
    window.clearTimeout(this.clipT);
    this.clipT = window.setTimeout(() => this.clipEl.classList.remove('is-on'), ms);
  }

  flashDamage(): void {
    this.vignette.classList.add('is-hit');
    window.setTimeout(() => this.vignette.classList.remove('is-hit'), 90);
  }

  /** Crosshair flare on a confirmed hit. kill = bigger/red, headshot = gold. */
  private crossT?: number;
  hitmarker(kind: 'normal' | 'headshot' | 'kill'): void {
    const c = this.crosshair;
    c.classList.remove('is-head', 'is-kill');
    if (kind === 'headshot') c.classList.add('is-head');
    else if (kind === 'kill') c.classList.add('is-kill');
    c.classList.add('is-mark');
    window.clearTimeout(this.crossT);
    this.crossT = window.setTimeout(() => {
      c.classList.remove('is-mark', 'is-head', 'is-kill');
    }, kind === 'kill' ? 180 : 120);
  }

  // ---- WeaponHudSink: truthful weapon name + ammo + reticle (playtest #5) ----

  /** Equipped weapon's name + ammo. Pips for finite pools, ∞ for unlimited, glyph for melee. */
  setWeapon(s: WeaponHudState): void {
    this.weapEl.style.display = '';
    this.weapName.textContent = s.name;
    this.weapAmmo.innerHTML = '';
    this.ammoPips.length = 0;
    if (s.melee) {
      this.weapAmmo.append(el('span', 'ph-hud-amelee', s.ammoLabel));
      return;
    }
    if (s.infinite || !Number.isFinite(s.max)) {
      this.weapAmmo.append(el('span', 'ph-hud-ainf', '∞'));
      return;
    }
    const max = Math.max(0, Math.round(s.max));
    const carried = Math.max(0, Math.round(s.carried));
    for (let i = 0; i < max; i++) {
      const p = el('span', `ph-hud-apip${i < carried ? ' is-on' : ''}`);
      this.ammoPips.push(p);
      this.weapAmmo.append(p);
    }
  }

  /** Per-frame reticle read: faint dot locked, tighter on aim, gold on draw, warn empty. */
  setReticle(state: ReticleState, drawPhase: number): void {
    const c = this.crosshair;
    c.classList.remove('is-ret', 'is-ret-aim', 'is-ret-draw', 'is-ret-empty');
    if (state === 'aim') c.classList.add('is-ret', 'is-ret-aim');
    else if (state === 'draw') c.classList.add('is-ret', 'is-ret-aim', 'is-ret-draw');
    else if (state === 'empty') c.classList.add('is-ret', 'is-ret-empty');
    else c.classList.add('is-ret'); // idle = persistent faint dot
    // Bow draw ring shrinks toward the reticle as the draw maxes (tension read).
    const drawing = state === 'draw';
    this.drawRing.classList.toggle('is-on', drawing);
    if (drawing) {
      const s = 1 - 0.6 * Math.min(1, Math.max(0, drawPhase)); // 1.0 → 0.4
      this.drawRing.style.transform = `translate(-50%,-50%) scale(${s.toFixed(3)})`;
    }
  }

  private wflashT?: number;
  /** Brief centred weapon-name flash on switch (obvious <0.3s swap feedback). */
  flashWeapon(name: string): void {
    this.weapFlash.textContent = name;
    this.weapFlash.classList.add('is-on');
    window.clearTimeout(this.wflashT);
    this.wflashT = window.setTimeout(() => this.weapFlash.classList.remove('is-on'), 850);
  }

  /** Low-hp heartbeat pulse vignette. intensity 0..1. Distinct from is-hit. */
  pulseVignette(intensity: number): void {
    this.vignette.style.setProperty('--pulse', String(intensity));
    this.vignette.classList.add('is-pulse');
    window.setTimeout(() => this.vignette.classList.remove('is-pulse'), 180);
  }

  showRoundEnd(r: RoundResult, onRestart: () => void): void {
    const o = el('div', 'ph-hud-overlay ph-hud-end');
    const p = el('div', 'ph-hud-panel');
    p.append(el('div', 'ph-hud-kicker', 'THE HUNT ENDS'));
    const title = r.mode === 'coop'
      ? (r.win ? 'THE TRIBE SURVIVES' : 'THE TRIBE STARVES')
      : r.winner === 'tie' ? 'NEITHER TRIBE PREVAILS'
      : `${r.winner === 'sapiens' ? 'HOMO SAPIENS' : 'NEANDERTHALS'} PREVAIL`;
    p.append(el('h1', `ph-hud-title${r.win ? '' : ' is-lose'}`, title));
    p.append(el('div', 'ph-hud-rule'));
    const total = Object.values(r.scores).reduce((a, n) => a + (n ?? 0), 0);
    if (r.mode === 'versus') {
      // N-way: one line per tribe that scored, ladder order, latin display name.
      const named = SPECIES_LADDER
        .map((l) => [l.species.toUpperCase(), r.scores[l.id as Species] ?? 0] as const)
        .filter(([, n]) => n > 0);
      for (const [name, n] of named.length ? named : [['MEAT', total] as const]) {
        const row = el('div', 'ph-hud-score');
        row.append(el('span', undefined, name), el('b', undefined, `MEAT × ${n}`));
        p.append(row);
      }
    } else {
      const row = el('div', 'ph-hud-score');
      row.append(el('span', undefined, 'MEAT GATHERED'),
        el('b', undefined, `× ${total}`));
      const row2 = el('div', 'ph-hud-score');
      row2.append(el('span', undefined, 'TIME SURVIVED'), el('b', undefined, fmtTime(r.survivedS)));
      p.append(row, row2);
    }
    const btn = el('button', 'ph-hud-btn', 'RETURN TO CAMP');
    btn.onclick = onRestart;
    p.append(btn);
    o.append(p);
    this.root.append(o);
  }

  dispose(): void { registerWeaponHud(null); this.root.remove(); }
}
