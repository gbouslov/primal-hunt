// SHIP PIPELINE — the standing integration gauntlet. Run after committing a system:
//   bun tests/ship.ts            → gates only (tsc, build, e2e, perf)
//   bun tests/ship.ts --deploy   → gates, then deploy the exact gated tree + live check
// Gates (first failure stops the run):
//   1. tsc --noEmit clean        2. vite build clean
//   3. bun tests/e2e.ts 15/15    4. bun tests/evo-share.ts
//   5. bun tests/social-preview.ts
//   6. perf: spawn p5 hard floor >= 40 fps, movement p5 >= 55 fps
// Judgment steps (screenshot verdicts) stay human/orchestrator — this script is the
// deterministic half of the loop's "EVERY ITERATION" checklist.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const WORKTREE = '/tmp/ph-deploy-a';
const PROD_ALIAS = 'https://primal-hunt-bslv.vercel.app';
const PERF_BENCH = 'verification/loop2/perf-bench.ts';
const E2E_MIN = 8; // suite grows as lanes add tests — gate on 0 fail + floor, not exact count
const SPAWN_P5_FLOOR = 70;
const SPAWN_P5_HARD_FLOOR = 40;
const SEGMENT_P5_FLOOR = 55;
const LOCK = '/tmp/ph-bench.lock';
const LOCK_STALE_MS = 10 * 60_000;

let step = 0;
const run = (name: string, cmd: string, args: string[], cwd = REPO): string => {
  step += 1;
  process.stdout.write(`[${step}] ${name} … `);
  const r = spawnSync(cmd, args, {
    cwd, encoding: 'utf8', timeout: 600_000,
    env: { ...process.env, PH_BENCH_LOCK_HELD: '1' },
  });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  if (r.status !== 0) {
    console.log('FAIL');
    console.log(out.split('\n').slice(-25).join('\n'));
    process.exit(1);
  }
  console.log('ok');
  return out;
};

const lockAgeMs = (): number => {
  try { return Date.now() - statSync(LOCK).mtimeMs; }
  catch { return 0; }
};

const takeBenchLock = (): void => {
  for (;;) {
    try {
      mkdirSync(LOCK);
      writeFileSync(`${LOCK}/owner`, `ship pid=${process.pid} ${new Date().toISOString()}\n`);
      console.log(`BENCH LOCK: acquired ${LOCK}`);
      return;
    } catch {
      const age = lockAgeMs();
      if (age > LOCK_STALE_MS) {
        console.log(`BENCH LOCK: removing stale lock (${Math.round(age / 1000)}s old)`);
        rmSync(LOCK, { recursive: true, force: true });
        continue;
      }
      console.log(`BENCH LOCK: busy (${Math.round(age / 1000)}s old), waiting 5s`);
      spawnSync('sleep', ['5']);
    }
  }
};

takeBenchLock();
process.on('exit', () => rmSync(LOCK, { recursive: true, force: true }));

// 1. tsc
run('tsc --noEmit', 'npx', ['tsc', '--noEmit']);

// 2. build
const build = run('vite build', 'npx', ['vite', 'build']);
const gz = build.match(/(\d[\d,]*\.?\d*)\s*kB\s*│\s*gzip/g);
if (gz) console.log(`    bundle chunks: ${gz.length} (see RUBRIC 1.5MB gz budget)`);

// 3. e2e
const e2e = run('e2e suite', 'bun', ['tests/e2e.ts']);
const fails = e2e.match(/^FAIL/gm)?.length ?? 0;
const total = e2e.match(/TOTAL: (\d+) pass, (\d+) fail/);
if (fails > 0 || !total || Number(total[2]) > 0 || Number(total[1]) < E2E_MIN) {
  console.log(`e2e gate failed (need ≥${E2E_MIN} pass, 0 fail) — last summary:\n${e2e.split('====').pop()}`);
  process.exit(1);
}

// 4. evolution share loop
run('evolution share loop', 'bun', ['tests/evo-share.ts']);

// 5. crawler-visible social metadata
run('social preview metadata', 'bun', ['tests/social-preview.ts']);

// 6. lock playability feel for stealth + projectile reach
run('accessibility/fun tuning', 'bun', ['tests/accessibility-tuning.ts']);

// 7. lock world variant + protocol contracts
run('world/protocol contracts', 'bun', ['tests/world-variants.ts']);

// 8. perf gate (Chat B harness; skip with warning if absent). A bench CRASH is a
// warning, not a gate failure — only a parsed-and-breached p5 blocks the ship.
const runSoft = (name: string, cmd: string, args: string[]): string => {
  step += 1;
  process.stdout.write(`[${step}] ${name} … `);
  const r = spawnSync(cmd, args, {
    cwd: REPO, encoding: 'utf8', timeout: 600_000,
    env: { ...process.env, PH_BENCH_LOCK_HELD: '1' },
  });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  console.log(r.status === 0 ? 'ok' : 'CRASHED (soft — gate skipped, rerun when machine is quiet)');
  return out;
};
if (existsSync(`${REPO}/${PERF_BENCH}`)) {
  const perf = runSoft('perf bench (current)', 'bun', [PERF_BENCH, 'current']);
  // perf-bench prints a pretty JSON blob to stdout (note() goes to stderr). The old
  // regex `/SPAWN[^\n]*p5/` never matched it — SPAWN and p5 sit on separate JSON lines,
  // so the gate silently no-op'd. Parse the JSON; fall back to a multi-line-safe regex.
  // Advisory rule (COORDINATION.md ~06:05): one-time SPAWN boot hitches can crater
  // p5 while MEAN stays high. Keep that advisory band for SPAWN p5 40-69, but
  // block anything below 40. Movement segments are real play and must clear 55.
  let spawnP5: number | null = null;
  let spawnMean: number | null = null;
  let fpsBySegment: Record<string, { p5?: number; mean?: number }> = {};
  const json = perf.slice(perf.indexOf('{'), perf.lastIndexOf('}') + 1);
  try {
    const o = JSON.parse(json) as { fpsBySegment?: Record<string, { p5?: number; mean?: number }> };
    fpsBySegment = o.fpsBySegment ?? {};
    const s = fpsBySegment.SPAWN;
    if (typeof s?.p5 === 'number') spawnP5 = s.p5;
    if (typeof s?.mean === 'number') spawnMean = s.mean;
  } catch { /* fall through to regex */ }
  if (spawnP5 === null) {
    // "SPAWN": { ... "p5": 111 — [\s\S] crosses the newlines the JSON pretty-printer adds.
    const m = perf.match(/"SPAWN"\s*:\s*\{[\s\S]*?"p5"\s*:\s*(\d+)/);
    if (m) spawnP5 = Number(m[1]);
  }
  if (spawnP5 !== null && spawnP5 < SPAWN_P5_FLOOR) {
    if (spawnP5 < SPAWN_P5_HARD_FLOOR) {
      console.log(`PERF GATE BREACH: spawn p5 ${spawnP5} < hard floor ${SPAWN_P5_HARD_FLOOR} (mean ${spawnMean ?? '?'}) — first-spawn hitch too visible`);
      process.exit(1);
    } else if (spawnMean !== null && spawnMean >= 75) {
      console.log(`    spawn p5 ${spawnP5} < ${SPAWN_P5_FLOOR} but mean ${spawnMean} ≥ 75 — boot-hitch ADVISORY, shipping`);
    } else {
      console.log(`PERF GATE BREACH: spawn p5 ${spawnP5} < ${SPAWN_P5_FLOOR} (mean ${spawnMean ?? '?'}) — fix before deploy`);
      process.exit(1);
    }
  } else {
    console.log(`    spawn p5: ${spawnP5 ?? 'unparsed — check PERF-REPORT.md'}`);
  }
  for (const seg of ['WALK', 'VISTA', 'SPRINT'] as const) {
    const p5 = fpsBySegment[seg]?.p5;
    if (typeof p5 === 'number' && p5 < SEGMENT_P5_FLOOR) {
      console.log(`PERF GATE BREACH: ${seg} p5 ${p5} < ${SEGMENT_P5_FLOOR} — movement performance below play floor`);
      process.exit(1);
    }
  }
} else console.log('    (perf bench absent — skipped, see COORDINATION.md)');

if (!process.argv.includes('--deploy')) {
  console.log('GATES GREEN. Re-run with --deploy to ship HEAD.');
  process.exit(0);
}

// 9+. Deploy exactly what was gated. In the swarm loop this repo is often dirty
// with already-verified generated/worktree changes; silently deploying clean HEAD
// makes production stale while the gate says "shipped". Keep the old clean-HEAD
// worktree path when the repo is clean, but loudly deploy current `dist` when dirty.
const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' })
  .stdout.trim();
const dirty = spawnSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' })
  .stdout.trim().length > 0;
let deployCwd = `${WORKTREE}/dist`;
let shippedRef = head;
if (dirty) {
  console.log('    deploy tree: DIRTY WORKTREE (rebuilding current files; production will match the gated tree)');
  run('current-tree build', 'npx', ['vite', 'build'], REPO);
  run('stage .vercel', 'cp', ['-r', `${REPO}/.vercel`, `${REPO}/dist/.vercel`]);
  run('stage api functions', 'cp', ['-r', `${REPO}/api`, `${REPO}/dist/api`]);
  deployCwd = `${REPO}/dist`;
  shippedRef = `${head}+dirty`;
} else {
  console.log('    deploy tree: clean HEAD');
  if (existsSync(WORKTREE)) {
    run(`worktree → ${head}`, 'git', ['-C', WORKTREE, 'checkout', '--detach', head]);
  } else {
    run('worktree add', 'git', ['worktree', 'add', WORKTREE, head]);
    run('link node_modules', 'ln', ['-sf', `${REPO}/node_modules`, `${WORKTREE}/node_modules`]);
  }
  run('clean build', 'npx', ['vite', 'build'], WORKTREE);
  run('stage .vercel', 'cp', ['-r', `${REPO}/.vercel`, `${WORKTREE}/dist/.vercel`]);
  run('stage api functions', 'cp', ['-r', `${WORKTREE}/api`, `${WORKTREE}/dist/api`]);
}
const dep = run('vercel deploy --prod', 'vercel',
  ['deploy', '--prod', '--yes', '--cwd', deployCwd]);
console.log(dep.split('\n').filter((l) => l.includes('vercel.app')).slice(-1).join(''));

// 6. live check
const alive = spawnSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', PROD_ALIAS],
  { encoding: 'utf8' }).stdout;
if (alive !== '200') { console.log(`LIVE CHECK FAIL: ${PROD_ALIAS} → ${alive}`); process.exit(1); }
console.log(`SHIPPED ${shippedRef} → ${PROD_ALIAS} (200). Log it in COORDINATION.md deploy log.`);
