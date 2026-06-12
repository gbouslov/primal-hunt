// Evolve/demote fullscreen edge-glow pulse (EVOLUTION-MODE.md "EVOLVE MOMENT").
// CSS-only: a fixed overlay with an inset glow, animated via class swap.
// z-index 880 — under the guide (890) and HUD layers (900/901).

const EVOLVE_MS = 1500; // white pulse while the camera grows
const DEMOTE_MS = 500; // red snap while you shrink + hunch

const CSS = `
.ph-evofx{position:fixed;inset:0;pointer-events:none;z-index:880;opacity:0}
.ph-evofx.is-evolve{
  box-shadow:inset 0 0 18vmin 4vmin rgba(255,250,235,.95);
  animation:ph-evofx-pulse ${EVOLVE_MS}ms ease-out forwards}
.ph-evofx.is-demote{
  box-shadow:inset 0 0 14vmin 3vmin rgba(225,40,20,.9);
  animation:ph-evofx-pulse ${DEMOTE_MS}ms ease-out forwards}
@keyframes ph-evofx-pulse{0%{opacity:0}12%{opacity:1}100%{opacity:0}}
`;

/** Self-contained screen-edge flash for rung changes. One instance per match UI. */
export class EvolveFX {
  private readonly el: HTMLDivElement;

  constructor(parent: HTMLElement = document.body) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.el = document.createElement('div');
    this.el.className = 'ph-evofx';
    parent.appendChild(this.el);
  }

  /** 1.5s white edge pulse — fire alongside camera growth + evolveSting(). */
  evolve(): void {
    this.pulse('is-evolve');
  }

  /** 0.5s red edge pulse — fire alongside the shrink + demoteSting(). */
  demote(): void {
    this.pulse('is-demote');
  }

  private pulse(cls: string): void {
    this.el.className = 'ph-evofx';
    void this.el.offsetWidth; // reflow restarts the CSS animation
    this.el.className = `ph-evofx ${cls}`;
  }
}
