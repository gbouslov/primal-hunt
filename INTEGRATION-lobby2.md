# INTEGRATION — Lobby v2 (character customization + live 3D preview)

Owner: lobby-v2 agent. Files: `src/ui/lobby.ts`, `src/ui/lobby.css`,
`src/ui/char-preview.ts` (new), additive types in `src/net/protocol.ts`.

## What changed

### protocol.ts (additive, wire-compatible)
- `WeaponKind = 'spear' | 'atlatl' | 'sling'` + `WEAPON_KINDS`. Weapons agent:
  keep your weapon-system union in sync with (or import) this one.
- `CavemanAppearance` — **canonical appearance schema**, JSON-safe, field-for-field
  aligned with `src/entities/caveman-parts.ts`:
  `{ species, gender: 'male'|'female', skinTone: 0–4, hairColor?: 'black'|'brown'|'red'|'grey', warpaint?: 'none'|'ochre'|'ash' }`.
  Avatar agents: your constructor takes exactly this object.
  UI swatch hexes live in `src/ui/char-preview.ts` (`SKIN_RAMPS` = 5-step
  samples of caveman-parts' SKIN_RAMP lerp, `HAIR_DEFS`, `WARPAINTS`) — kept
  mirrored so swatches match the rendered mesh.
- `PlayerProfile` gained **optional** `appearance?` / `loadout?` (optional so
  existing literals in main.ts keep compiling and old peers stay compatible).
  `LobbyMember = PlayerProfile & { ready }` — hello/update lobby messages now
  carry appearance + loadout automatically.

### Session payload (the main.ts ripple)
`Session.self` is now `PlayerProfile & { appearance: CavemanAppearance; loadout: WeaponKind }`
— required at the session boundary. Integrator TODO in `src/main.ts`:
1. `bootGame(net, self)` — widen the signature to
   `self: PlayerProfile & { appearance: CavemanAppearance; loadout: WeaponKind }`
   (or just keep `PlayerProfile` and read the optionals; the lobby always fills them).
2. Line ~110 (`hello` handler): store `appearance`/`loadout` into `profiles` —
   `profiles.set(from, { id: from, ...msg.member })` — and pass `appearance`
   to the avatar used for remote players (currently `RemoteAvatar`; the
   realistic-avatar agent's class takes the appearance object directly).
3. Line ~130 (`helloMsg`): build from the full self —
   `member: { ...self, ready: true }` — so in-game late joiners get your look.
4. Starting weapon: hand `self.loadout` to the weapon system on spawn
   (weapons agent's INTEGRATION doc governs the API).

### Lobby UX
- Title screen: name, species cards, customization panel (gender, 5 skin
  swatches from the per-species ramp, 4 hair chips, 3 warpaint chips, 3
  illustrated weapon cards — inline SVG, no asset files). Every selection
  updates the live preview instantly, plays `uiClick`, and persists to
  localStorage key `ph-look-v1`.
- Party screen: roster now shows each member's weapon; the preview pane shows
  the whole party as a lineup on the dais (self centered, shallow arc, up to
  8) with HTML name labels. Re-renders on every hello/update/leave.
- `GameAudio.get().attachGestureInit()` is called in the Lobby constructor, so
  audio is live from the first click (was previously a main.ts concern; safe
  to call twice).

### char-preview.ts
- Self-contained `CharPreview` (own small `THREE.WebGLRenderer`, NOT the game
  engine). Stone dais, flickering ember key light (shadowed), cool moon rim,
  hemisphere fill, rising ember particles, slow turntable (gentle sway once a
  party forms). `dispose()` cancels the RAF and frees all GPU resources —
  called from `Lobby.begin()` before `onStart` fires.
- **Avatar source is a swappable factory** behind one interface
  (`{ group, update(dt, time, anim, speed01) }`), priority order:
  1. `src/entities/realistic-avatar.ts` (RPM GLB pipeline; probed via runtime
     dynamic import — exports tried: `RealisticAvatar`, `Avatar`, default —
     so its absence never breaks tsc/build; preview auto-upgrades when found)
  2. `src/entities/caveman.ts` `Caveman` (static import, ships in the bundle,
     used immediately — this is what renders today)
  3. built-in low-poly mannequin (only if a ctor throws)
  Avatar-pipeline agent: the realistic-avatar probe uses `@vite-ignore`, which
  resolves in the Vite **dev server** but is not bundled in prod builds — when
  your module lands, either flip `probeAvatar` to a static import (one line in
  `char-preview.ts`) or call the exported `setAvatarCtor(RealisticAvatar)`
  from main.ts before constructing the Lobby.

## Verifier notes
- `bunx tsc --noEmit` clean at hand-off (whole project).
- Preview budget: one extra WebGL context only while the lobby is open;
  destroyed on BEGIN HUNT. Check DevTools for "WebGL context lost" warnings —
  there should be none after start.
