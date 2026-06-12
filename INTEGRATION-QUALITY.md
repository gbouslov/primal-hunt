# INTEGRATION-QUALITY — Graphics settings overlay wiring

Chat A owns `src/ui/settings.ts`.  This document specifies exactly what changes to
make so the ESC overlay gains a GRAPHICS section backed by `WorldQuality`.

Read INTEGRATION-FEEL2.md first to understand the existing settings pattern.  This
doc follows the same format: **WHERE**, **WHY**, exact code blocks.

---

## 0. Background

`src/world/world-quality.ts` exports a singleton `WorldQuality` registry.  World
systems (clouds, mist, debris, aurora, water) call `WorldQuality.register()` with a
`QualityControl` descriptor.  Settings calls `WorldQuality.restore()` once at boot
and `WorldQuality.apply(key, v)` on each user change.  Late-registering systems pick
up restored values automatically — no ordering dependency.

The registry is also exposed as `window.__phq` for devtools / e2e tests.

---

## 1. Extend the `PhSettings` type

**WHERE:** `src/ui/settings.ts`, the `PhSettings` interface and `DEFAULTS` constant.

**WHY:** Persist graphics controls in the existing `ph-settings-v1` blob so all
settings round-trip together.  A nested `graphics` object avoids key collisions with
existing flat fields.

```ts
// add to PhSettings interface:
graphics: Record<string, number>;

// add to DEFAULTS:
graphics: {},
```

The `load()` function already does `{ ...DEFAULTS, ...raw }` — a missing `graphics`
key in localStorage will default to `{}`, which is correct (each system's `def` value
applies as the system registers).

---

## 2. Import WorldQuality and call restore() at construction

**WHERE:** Top of `src/ui/settings.ts` (imports) and inside the `Settings` constructor,
after `load()` runs.

**WHY:** Systems may register before or after Settings is constructed — `restore()`
queues pending values so late-registering systems still get their saved value.

```ts
// --- add import at top of settings.ts ---
import { WorldQuality } from '../world/world-quality';

// --- inside Settings constructor, after `this.s = load()` equivalent ---
WorldQuality.restore(this.s.graphics);
```

Exact position: after the existing hook pushes at lines 53–57 (quality, volume, fov,
blood), add:

```ts
WorldQuality.restore(this.s.graphics);
```

---

## 3. Render the GRAPHICS section in `build()`

**WHERE:** `Settings.build()` private method, after the existing `toggleRow('Reduce
Blood', ...)` line (line ~116) and before `btn('RESUME', ...)`.

**WHY:** One code path renders all registered controls — no per-control wiring in
main.ts.  The loop reads `WorldQuality.list()` at panel-build time, so controls
registered before `build()` are included.  Because `build()` is called from the
constructor (which runs after `restore()`), systems that register before construction
are captured; systems that register after (async loads) will miss this paint — that
is acceptable for the first implementation (the panel only opens at runtime, by which
time all systems are initialised).

```ts
// ---- add a private helper method ----
private buildGraphicsSection(): HTMLElement {
  const section = div('ph-set-section');
  const heading = div('ph-set-section-title');
  heading.textContent = 'GRAPHICS';
  section.append(heading);

  for (const ctrl of WorldQuality.list()) {
    if (ctrl.kind === 'toggle') {
      const init = ctrl.get() !== 0;
      section.append(this.toggleRow(ctrl.label, init, (v) => {
        const num = v ? 1 : 0;
        ctrl.set(num);
        this.s.graphics[ctrl.key] = num;
        this.persist();
      }));
    } else {
      // slider
      section.append(this.slider(
        ctrl.label,
        ctrl.get(),
        ctrl.min ?? 0,
        ctrl.max ?? 1,
        ctrl.step ?? 0.01,
        (v) => {
          ctrl.set(v);
          this.s.graphics[ctrl.key] = v;
          this.persist();
        },
        (v) => v.toFixed(2),
      ));
    }
  }
  return section;
}
```

Then in `build()`, insert one line before the RESUME button:

```ts
panel.append(this.buildGraphicsSection());
```

Add the section heading CSS alongside the existing styles in `injectStyle()`:

```ts
.ph-set-section{margin-top:20px;border-top:1px solid rgba(232,226,212,.12);padding-top:12px;}
.ph-set-section-title{font-size:11px;letter-spacing:.18em;text-transform:uppercase;
  opacity:.5;margin-bottom:10px;}
```

---

## 4. Persist on every change (already handled)

`this.persist()` inside each onChange lambda (shown above) calls
`localStorage.setItem(KEY, JSON.stringify(this.s))`, which now includes `graphics`.
No additional change needed — the existing `persist()` method is sufficient.

---

## 5. Engine-level controls — Chat A should register these into WorldQuality

The following visual knobs are owned by Chat A's systems.  Registering them into
`WorldQuality` lets the GRAPHICS section loop (§3) render them automatically without
any additional settings.ts changes.

Add the snippet below to the relevant file immediately after the system is
constructed / the relevant resource is available.

### 5a. Ambient Occlusion (postfx.ts or wherever AO is toggled)

```ts
import { WorldQuality } from './world/world-quality';

WorldQuality.register({
  key: 'ao.enabled',
  label: 'Ambient Occlusion',
  kind: 'toggle',
  def: 1,
  set: (v) => { postfx.setAO(v !== 0); },
  get: () => postfx.aoEnabled ? 1 : 0,
});
```

### 5b. God Rays (postfx.ts)

```ts
WorldQuality.register({
  key: 'godrays.enabled',
  label: 'God Rays',
  kind: 'toggle',
  def: 1,
  set: (v) => { postfx.setGodRays(v !== 0); },
  get: () => postfx.godRaysEnabled ? 1 : 0,
});
```

### 5c. Shadow Map Resolution

```ts
WorldQuality.register({
  key: 'shadow.mapsize',
  label: 'Shadow Quality',
  kind: 'slider',
  min: 2048,
  max: 4096,
  step: 2048,
  def: 2048,
  set: (v) => { renderer.shadowMap.needsUpdate = true; sun.shadow.mapSize.set(v, v); },
  get: () => sun.shadow.mapSize.width,
});
```

### 5d. Pixel Ratio

```ts
WorldQuality.register({
  key: 'renderer.pixelratio',
  label: 'Render Scale',
  kind: 'slider',
  min: 0.5,
  max: 2,
  step: 0.25,
  def: 1,
  set: (v) => { renderer.setPixelRatio(v); },
  get: () => renderer.getPixelRatio(),
});
```

### 5e. Grass Density (grass.ts)

```ts
// At the bottom of GrassSystem constructor or after mesh is built:
WorldQuality.register({
  key: 'grass.density',
  label: 'Grass Density',
  kind: 'slider',
  min: 0,
  max: 1,
  step: 0.25,
  def: 1,
  set: (v) => { grassSystem.setDensity(v); },
  get: () => grassSystem.density,
});
```

(Add `density: number` field and `setDensity(v: number)` method to GrassSystem —
simplest impl: store the scalar and multiply blade count at the next rebuild tick.)

---

## 6. Registry keys owned by world systems (next swarm phase)

The following keys **will** be registered by my world systems in the next phase.
Settings.ts requires no changes to accommodate them — the `list()` loop handles them
automatically once registered.

| key | label | kind | min | max | step | def |
|---|---|---|---|---|---|---|
| `debris.density` | Debris Density | slider | 0 | 1 | 0.1 | 1 |
| `mist.enabled` | Ground Mist | toggle | — | — | — | 1 |
| `mist.count` | Mist Particles | slider | 0 | 10 | 1 | 5 |
| `clouds.count` | Cloud Count | slider | 4 | 16 | 1 | 14 |
| `aurora.enabled` | Aurora | toggle | — | — | — | 1 |
| `aurora.intensity` | Aurora Intensity | slider | 0 | 1 | 0.05 | 0.6 |
| `water.detail` | Water Detail | toggle | — | — | — | 1 |

Each system registers on construction; the panel builds after systems boot, so all
keys appear in the GRAPHICS section without further settings.ts work.

---

## 7. Summary of changes to settings.ts

1. **Import** `WorldQuality` from `'../world/world-quality'`.
2. **Add** `graphics: Record<string, number>` to `PhSettings` interface + `graphics: {}` to `DEFAULTS`.
3. **Call** `WorldQuality.restore(this.s.graphics)` in the constructor (after `load()`).
4. **Add** `buildGraphicsSection()` private helper method.
5. **Call** `panel.append(this.buildGraphicsSection())` in `build()` before the RESUME button.
6. **Add** two CSS rules for `.ph-set-section` and `.ph-set-section-title` in `injectStyle()`.

No other files require changes.  Chat A's engine-level systems (§5) register into
`WorldQuality` on their own and the UI loop picks them up — zero further coupling.
