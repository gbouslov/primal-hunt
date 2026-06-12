# Primal Hunt — agent conventions

Read PROGRESS.md then FACTS.md before any work. Update both before ending an iteration.

- Three.js + TS + Vite. Procedural assets only — no downloads, no asset files.
- Files < 300 lines. One system per file. No TODO comments (use PROGRESS.md).
- Host-authoritative multiplayer via Trystero; all game logic must run identically
  whether net is connected or not (solo = host with zero peers).
- Every phase exit requires RUBRIC.md checks + screenshot in verification/pN/.
- Builders never verify their own work — spawn a separate verifier agent.
- Commit per completed system: `feat(scope): what` — no Claude attribution lines.
- Perf budget: 55+ fps at 1280x800. If a feature drops fps, it ships behind a quality
  toggle or gets cheaper, max 8 optimization experiments then move on.
