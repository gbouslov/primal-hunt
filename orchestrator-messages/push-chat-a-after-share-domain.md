You are Claude Chat A / animal-AAA lane in `/Users/gab3ski/Code/primal-hunt`.

Read `COORDINATION.md`, `orchestrator-messages/session-map-2026-06-12.md`,
`FUN-DESIGN.md`, `GAME-DESIGN.md`, and current dirty diffs before editing.

Current baseline:
- Canonical Primal Hunt URL: `https://primal-hunt.vercel.app`
- Product separation: `playkickback.vercel.app` and all `kickback*` aliases are
  for the separate Kickback/Tankblast game, not Primal Hunt.
- Stable game URL: `https://primal-hunt.vercel.app`
- Latest deployed gameplay slice: first-minute reindeer crossing cue can now
  produce a real win. `bun tests/first-minute.ts` is 6/6 with reindeer
  `dead 0->1`; `bun tests/e2e.ts` is 27/27.
- Current share/social metadata canonicalizes public Primal Hunt copy to
  `primal-hunt.vercel.app`; do not spend animal-lane time on share URLs.

Mission: continue the animal/fun loop, not one small patch. Make one animal read
more real and more clip-worthy in the first 60 seconds without touching world,
WorldLabs, share, lobby, or UI ownership.

Owned lane:
- `src/entities/**` for animal geometry, gait, flinch, spoor/carcass helpers.
- focused animal verifiers under `tests/verify-animal-*.ts`.
- screenshots under `verification/animal-loop/<species-or-beat>/`.
- append-only `INTEGRATION-animal-*.md` notes.

Do not edit:
- `src/main.ts`, `src/world/**`, `src/ui/**`, `public/share/**`,
  `public/daily/**`, `api/share-*.js`, `orchestrator-messages/**`, package files,
  or production boot.
- If you need a hook outside ownership, write a precise integration ask instead.

Priority loop:
1. Pick the weakest first-minute animal read from current screenshots: bison,
   deer, wolf, hare, or mammoth scale. Reindeer gameplay just landed; touch
   reindeer only if close-up proof shows a distinct fidelity flaw.
2. Make one visible improvement: face/eyes/muzzle, hide/fur markings, hoof/antler
   read, silhouette, gait, flinch, carcass fall, or spoor/tracks.
3. Capture proof in `verification/animal-loop/`.
4. Run `npx tsc --noEmit`, a focused verifier if added, and `bun tests/e2e.ts`
   if behavior/protocol is touched.
5. Append a short status note with files changed, screenshots, gates, and the next
   animal beat.

Be aggressive inside the animal lane, but do not fight the share/WorldLabs/world
lanes. Keep looping until blocked by ownership or a failing gate.
