/**
 * Pre-world loading overlay. The lobby already gates entry; after BEGIN the
 * world build (terrain + vegetation + herd) blocks the main thread for
 * seconds, so the overlay must PAINT before that work starts:
 *
 *   showLoading().then(() => { bootGame(net, self); hideLoading(); });
 *
 * showLoading() resolves after a double requestAnimationFrame — i.e. once the
 * browser has actually composited the overlay frame.
 */

const CSS = `
#ph-loading {
  position: fixed; inset: 0; z-index: 60; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 18px;
  background: #0a0e12; color: #e8e2d4; pointer-events: auto;
  font-family: ui-monospace, monospace; transition: opacity 0.45s;
}
#ph-loading.ph-hidden { opacity: 0; pointer-events: none; }
#ph-loading .ph-track {
  font-size: 20px; letter-spacing: 6px; font-weight: 600;
  background: linear-gradient(100deg, #6b6357 38%, #f4eddc 50%, #6b6357 62%);
  background-size: 240% 100%; -webkit-background-clip: text; background-clip: text;
  color: transparent; animation: ph-shimmer 1.7s linear infinite;
}
#ph-loading .ph-sub { font-size: 12px; color: #6f6657; letter-spacing: 2px; }
@keyframes ph-shimmer { from { background-position: 200% 0; } to { background-position: -40% 0; } }
`;

let overlay: HTMLDivElement | null = null;

function ensure(): HTMLDivElement {
  if (overlay) return overlay;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  overlay = document.createElement('div');
  overlay.id = 'ph-loading';
  overlay.innerHTML =
    '<div class="ph-track">TRACKING THE HERD&hellip;</div>' +
    '<div class="ph-sub">SHAPING THE STEPPE</div>';
  document.body.appendChild(overlay);
  return overlay;
}

/** Show the overlay; resolves once it has painted (safe to start blocking work). */
export function showLoading(label?: string): Promise<void> {
  const el = ensure();
  if (label) el.querySelector('.ph-track')!.textContent = label;
  el.classList.remove('ph-hidden');
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

/** Fade the overlay out (kept in the DOM for reuse on round restarts). */
export function hideLoading(): void {
  overlay?.classList.add('ph-hidden');
}
