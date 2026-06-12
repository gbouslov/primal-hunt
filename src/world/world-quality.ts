/**
 * WorldQuality — dependency-free quality registry.
 *
 * World systems call WorldQuality.register() with a QualityControl descriptor.
 * The settings overlay (settings.ts) calls WorldQuality.restore() once at boot
 * (from the ph-settings-v1 graphics blob) and WorldQuality.apply() on each change.
 *
 * Late-registration is safe: restore() accumulates pending values and register()
 * flushes any pending value for the key immediately on registration.
 *
 * window.__phq is exposed for devtools / test discovery (guarded so SSR is safe).
 */

export interface QualityControl {
  /** Unique snake_case key stored in the graphics blob. */
  key: string;
  /** Human-readable label for the settings overlay. */
  label: string;
  /** 'toggle' → treated as 0/1 boolean; 'slider' → continuous range. */
  kind: 'toggle' | 'slider';
  min?: number;
  max?: number;
  step?: number;
  /** Default value (0 or 1 for toggles; numeric for sliders). */
  def: number;
  set(v: number): void;
  get(): number;
}

// ---- singleton state --------------------------------------------------------

const _controls = new Map<string, QualityControl>();
/** Values restored before the owning system registered — flushed on register(). */
const _pending = new Map<string, number>();

// ---- public API -------------------------------------------------------------

export const WorldQuality = {
  /**
   * Register a quality control.  If restore() was called before this system
   * loaded, the pending value is applied immediately.
   */
  register(c: QualityControl): void {
    _controls.set(c.key, c);
    if (_pending.has(c.key)) {
      c.set(_pending.get(c.key)!);
      _pending.delete(c.key);
    }
  },

  /** Ordered list of registered controls (registration order). */
  list(): QualityControl[] {
    return Array.from(_controls.values());
  },

  /**
   * Apply a single value by key.  Unknown keys are silently ignored so that
   * stale localStorage entries never throw.
   */
  apply(key: string, v: number): void {
    const c = _controls.get(key);
    if (c) {
      c.set(v);
    }
    // Store even if not yet registered — system may load asynchronously.
    else {
      _pending.set(key, v);
    }
  },

  /**
   * Returns a plain-object snapshot of current values (registered + pending).
   * Safe to JSON.stringify and store in localStorage.
   */
  snapshot(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, c] of _controls) out[k] = c.get();
    // Include any pending values that haven't been claimed yet.
    for (const [k, v] of _pending) out[k] = v;
    return out;
  },

  /**
   * Bulk-restore from a saved blob (e.g. localStorage graphics:{} key).
   * Unknown keys are queued as pending so late-registering systems still pick
   * them up.  Call once at Settings construction time, before systems boot.
   */
  restore(s: Record<string, number>): void {
    for (const [k, v] of Object.entries(s)) {
      WorldQuality.apply(k, v);
    }
  },
} as const;

// ---- devtools / test exposure -----------------------------------------------

if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__phq = WorldQuality;
}
