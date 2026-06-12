/**
 * Pre-world loading overlay. The lobby already gates entry; after BEGIN the
 * world build (terrain + vegetation + herd) blocks the main thread for
 * seconds, so the overlay must PAINT before that work starts:
 *
 *   showLoading().then(() => { bootGame(net, self); hideLoading(); });
 *
 * showLoading() resolves after a double requestAnimationFrame plus a short hold:
 * the browser has composited the overlay, and the player has actually seen the
 * cave-wall handoff before blocking world work begins. hideLoading() keeps the
 * overlay visible briefly enough after boot for the transition to register.
 *
 * Look: firelit cave wall. Charcoal field, ember glow pooling from below,
 * hand-drawn ochre pictographs (herd + hunter) that draw themselves on, a
 * shimmering track line, and rotating hunter's-wisdom tips. Palette is the
 * ART-DIRECTION UI trio: bone #e8dfc8, ochre #b8742f, charcoal #14181d.
 */

const TIPS = [
  'CROUCH. THE HERD SMELLS HASTE.',
  'FIRE TURNS A STAMPEDE. SO DO YOU.',
  'CRACKING ICE CARRIES A MAMMOTH POORLY.',
  'THE KYLIE CURVES. LEAD YOUR THROW.',
  'WOLVES TEST YOU. WOUND ONE AND THEY THINK TWICE.',
  'ZUMA AND KETA FLANK LEFT. DRIVE THE PANIC.',
  'FEED THE FIRE. THE TRIBE REMEMBERS.',
];

// Stick-figure pictographs as stroke paths: a mammoth (dome skull, hump, tusks),
// two deer ahead of it, a hunter mid-throw behind. Drawn on via dash animation.
const PICTOGRAPH = `
<svg viewBox="0 0 560 120" fill="none" stroke="#b8742f" stroke-width="2.5"
     stroke-linecap="round" stroke-linejoin="round" class="ph-picto">
  <path class="ph-draw" style="--len:340" d="M340 92 q-6 -44 36 -52 q40 -8 58 14 q14 18 8 38 m-8 -34 q18 -2 30 12 q8 10 4 22 m-96 0 v-16 m22 16 v-14 m40 14 v-12 m18 12 v-10"/>
  <path class="ph-draw" style="--len:120" d="M452 64 q16 8 14 24 q-2 8 -12 6"/>
  <path class="ph-draw" style="--len:200" d="M210 94 q2 -28 22 -30 q16 -2 20 12 q2 10 -4 20 m-30 -2 v-12 m22 12 v-10 M228 62 l8 -12 l8 10"/>
  <path class="ph-draw" style="--len:200" d="M130 96 q0 -24 18 -27 q14 -2 18 10 q3 9 -3 19 m-26 -2 v-11 m19 11 v-9 M146 67 l7 -11 l7 9"/>
  <path class="ph-draw" style="--len:260" d="M52 96 l6 -26 l10 -8 l-4 -12 q-2 -8 6 -10 q8 -2 10 6 l2 12 l16 -10 l28 -6 m-44 18 l-6 28 m10 -30 l10 26"/>
</svg>`;

const CSS = `
#ph-loading {
  position: fixed; inset: 0; z-index: 1000; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 26px; overflow: hidden;
  background:
    radial-gradient(120% 90% at 50% 118%, rgba(214,108,34,0.34) 0%, rgba(150,62,18,0.16) 34%, rgba(20,24,29,0) 62%),
    radial-gradient(80% 60% at 50% -10%, rgba(58,74,96,0.25) 0%, rgba(20,24,29,0) 60%),
    #14181d;
  color: #e8dfc8; pointer-events: auto;
  font-family: ui-monospace, monospace; transition: opacity 0.6s;
}
#ph-loading.ph-hidden { opacity: 0; pointer-events: none; }
#ph-loading::after { /* breathing firelight on the whole wall */
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(90% 70% at 50% 115%, rgba(255,170,80,0.12), transparent 60%);
  animation: ph-breathe 3.2s ease-in-out infinite;
}
#ph-loading .ph-picto { width: min(560px, 82vw); opacity: 0.92;
  filter: drop-shadow(0 0 6px rgba(184,116,47,0.35)); }
#ph-loading .ph-draw { stroke-dasharray: var(--len); stroke-dashoffset: var(--len);
  animation: ph-drawon 2.2s ease-out forwards; }
#ph-loading .ph-draw:nth-child(2) { animation-delay: 0.5s; }
#ph-loading .ph-draw:nth-child(3) { animation-delay: 0.9s; }
#ph-loading .ph-draw:nth-child(4) { animation-delay: 1.2s; }
#ph-loading .ph-draw:nth-child(5) { animation-delay: 1.5s; }
#ph-loading .ph-track {
  font-size: 21px; letter-spacing: 7px; font-weight: 600;
  background: linear-gradient(100deg, #6b6357 38%, #f4eddc 50%, #6b6357 62%);
  background-size: 240% 100%; -webkit-background-clip: text; background-clip: text;
  color: transparent; animation: ph-shimmer 1.7s linear infinite;
}
#ph-loading .ph-bar { width: min(280px, 60vw); height: 2px; border-radius: 1px;
  background: rgba(232,223,200,0.12); overflow: hidden; }
#ph-loading .ph-bar i { display: block; height: 100%; width: 38%;
  background: linear-gradient(90deg, transparent, #b8742f 30%, #e8dfc8 50%, #b8742f 70%, transparent);
  animation: ph-scan 1.5s ease-in-out infinite; }
#ph-loading .ph-sub { font-size: 12px; color: #8a7f6a; letter-spacing: 3px;
  min-height: 16px; text-align: center; padding: 0 24px; max-width: 90vw;
  transition: opacity 0.4s; }
#ph-loading .ph-sub.ph-tipfade { opacity: 0; }
@keyframes ph-shimmer { from { background-position: 200% 0; } to { background-position: -40% 0; } }
@keyframes ph-drawon { to { stroke-dashoffset: 0; } }
@keyframes ph-scan { 0% { transform: translateX(-110%); } 100% { transform: translateX(380%); } }
@keyframes ph-breathe { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
`;

let overlay: HTMLDivElement | null = null;
let tipTimer: ReturnType<typeof setInterval> | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let shownAt = 0;
const MIN_VISIBLE_MS = 1400;
const INTRO_VISIBLE_MS = 550;
const POST_BOOT_VISIBLE_MS = 1400;

function ensure(): HTMLDivElement {
  if (overlay) return overlay;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  overlay = document.createElement('div');
  overlay.id = 'ph-loading';
  overlay.innerHTML =
    PICTOGRAPH +
    '<div class="ph-track">TRACKING THE HERD&hellip;</div>' +
    '<div class="ph-bar"><i></i></div>' +
    '<div class="ph-sub"></div>';
  document.body.appendChild(overlay);
  return overlay;
}

function startTips(el: HTMLDivElement): void {
  const sub = el.querySelector('.ph-sub') as HTMLDivElement;
  let i = Math.floor(Math.random() * TIPS.length);
  sub.textContent = TIPS[i];
  stopTips();
  tipTimer = setInterval(() => {
    sub.classList.add('ph-tipfade');
    setTimeout(() => {
      i = (i + 1) % TIPS.length;
      sub.textContent = TIPS[i];
      sub.classList.remove('ph-tipfade');
    }, 400);
  }, 3200);
}

function stopTips(): void {
  if (tipTimer) { clearInterval(tipTimer); tipTimer = null; }
}

/** Show the overlay; resolves once it has painted (safe to start blocking work). */
export function showLoading(label?: string): Promise<void> {
  const el = ensure();
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  if (label) el.querySelector('.ph-track')!.textContent = label;
  el.querySelectorAll<SVGPathElement>('.ph-draw').forEach((p) => { // replay draw-on
    p.style.animation = 'none';
    void p.getBoundingClientRect();
    p.style.animation = '';
  });
  startTips(el);
  shownAt = performance.now();
  el.classList.remove('ph-hidden');
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      setTimeout(resolve, INTRO_VISIBLE_MS);
    }));
  });
}

/** Fade the overlay out (kept in the DOM for reuse on round restarts). */
export function hideLoading(): void {
  if (!overlay) return;
  if (hideTimer) clearTimeout(hideTimer);
  const wait = Math.max(POST_BOOT_VISIBLE_MS, MIN_VISIBLE_MS - (performance.now() - shownAt));
  hideTimer = setTimeout(() => {
    overlay?.classList.add('ph-hidden');
    stopTips();
    hideTimer = null;
  }, wait);
}
