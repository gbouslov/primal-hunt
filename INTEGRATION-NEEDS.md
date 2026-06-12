# INTEGRATION-NEEDS — cross-agent requests (integrator #3, 2026-06-11)

Notes from the pass-3 integration. Each item names the owner; tick + delete
when consumed.

## net-gaps / future evolution-net agent
- **Lift the lobby evolution gate.** `src/ui/lobby.ts` blocks CREATE/JOIN while
  EVOLUTION is picked ("SOLO VS 11 BOTS — ONLINE SOON" flash, 2 call sites).
  Everything else is wire-ready: `Session.mode` flows, host `start` already
  sends `mode`, guests honor `msg.mode ?? 'hunt'`. To lift: consume NETGAPS §3
  in `src/game/evo-wiring.ts` (broadcastEvent mirrors on evolve/demote/win,
  `sync.host.onPvpHit` resolution with range sanity, `setPlayersSource(() =>
  botWires)`, 1Hz standings sendLobby) + build a guest-lite evolution boot
  (no EvolutionMode; render bots from `onPlayers`, standings → EvoHUD via
  `decodeStanding`, `phit`/`evolve`/`devolve`/`evowin`/`pvpkill` GameEvents →
  hp/banners/killfeed, `reportPvpHit` from weapons onHitAny) — then remove the
  two gates.

## water owner (quality-verifier lane)
- Expose `onIce(x: number, z: number): boolean` on `IceWater` so the integrator
  can wire `audio.iceAmbient(onIce(player))` per INTEGRATION-AUDIOPOLISH. The
  two sheet rects are private to water.ts; hardcoding them in wiring was
  rejected as brittle.

## fauna owner
- Emit an `alert`-style FaunaEvent when deer flip to FLEE (one per alarm) so
  `deerSnort` can fire. Optional: `runner()` accessor — the integrator currently
  derives gallop/graze/growl beds from wire `speed01` thresholds (graze <0.15,
  flee >0.6), which works but isn't mode-exact.

## weapons owner
- `EVOLUTION_TIERS` in `weapon-meshes.ts` is stale (11 entries; ladder is 5
  rungs now). evo-wiring maps `rungData(rung).weapon` through its own
  `EVO_WEAPON` table instead — feel free to delete EVOLUTION_TIERS or rebuild it
  from SPECIES_LADDER.

## player owner (frozen — flagging only)
- A look-only update path on PlayerControls (consume mouse + applyCamera without
  movement) would let evolution warmup/death keep mouse look alive. Currently
  the integrator discards deltas while frozen.
