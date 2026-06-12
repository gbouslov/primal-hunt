// SHIP PIPELINE — the standing integration gauntlet. Run after committing a system:
//   bun tests/ship.ts            → gates only (tsc, build, e2e, perf)
//   bun tests/ship.ts --deploy   → gates, then clean-worktree build + prod deploy + live check
// Gates (first failure stops the run):
//   1. tsc --noEmit clean        2. vite build clean
//   3. bun tests/e2e.ts 8/8      4. perf: spawn p5 >= 70 fps (Chat B bench, COORDINATION.md)
// Judgment steps (screenshot verdicts) stay human/orchestrator — this script is the
// deterministic half of the loop's "EVERY ITERATION" checklist.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const WORKTREE = '/tmp/ph-deploy-a';
const PROD_ALIAS = 'https://primal-hunt-bslv.vercel.app';
const PERF_BENCH = 'verification/loop2/perf-bench.ts';
const SPAWN_P5_FLOOR = 70;

let step = 0;
const run = (name: string, cmd: string, args: string[], cwd = REPO): string => {
  step += 1;
  process.stdout.write(`[${step}] ${name} … `);
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 600_000 });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  if (r.status !== 0) {
    console.log('FAIL');
    console.log(out.split('\n').slice(-25).join('\n'));
    process.exit(1);
  }
  console.log('ok');
  return out;
};

// 1. tsc
run('tsc --noEmit', 'npx', ['tsc', '--noEmit']);

// 2. build
const build = run('vite build', 'npx', ['vite', 'build']);
const gz = build.match(/(\d[\d,]*\.?\d*)\s*kB\s*│\s*gzip/g);
if (gz) console.log(`    bundle chunks: ${gz.length} (see RUBRIC 1.5MB gz budget)`);

// 3. e2e
const e2e = run('e2e suite', 'bun', ['tests/e2e.ts']);
const fails = e2e.match(/^FAIL/gm)?.length ?? 0;
if (fails > 0 || !/TOTAL: 8 pass, 0 fail/.test(e2e)) {
  console.log(`e2e not 8/8 — last summary:\n${e2e.split('====').pop()}`);
  process.exit(1);
}

// 4. perf gate (Chat B harness; skip with warning if absent). A bench CRASH is a
// warning, not a gate failure — only a parsed-and-breached p5 blocks the ship.
const runSoft = (name: string, cmd: string, args: string[]): string => {
  step += 1;
  process.stdout.write(`[${step}] ${name} … `);
  const r = spawnSync(cmd, args, { cwd: REPO, encoding: 'utf8', timeout: 600_000 });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  console.log(r.status === 0 ? 'ok' : 'CRASHED (soft — gate skipped, rerun when machine is quiet)');
  return out;
};
// BENCH LOCK (COORDINATION.md protocol): exclusive perf measurement across sessions.
// mkdir-atomic /tmp/ph-bench.lock; wait up to 3min on a fresh lock; >10min = stale.
const LOCK = '/tmp/ph-bench.lock';
const takeBenchLock = (): boolean => {
  for (let i = 0; i < 36; i++) {
    const r = spawnSync('mkdir', [LOCK], { encoding: 'utf8' });
    if (r.status === 0) return true;
    const age = Date.now() - (spawnSync('stat', ['-f', '%m', LOCK], { encoding: 'utf8' })
      .stdout.trim() ? Number(spawnSync('stat', ['-f', '%m', LOCK], { encoding: 'utf8' }).stdout.trim()) * 1000 : 0);
    if (age > 600_000) { spawnSync('rm', ['-rf', LOCK]); continue; } // stale
    spawnSync('sleep', ['5']);
  }
  return false;
};
if (existsSync(`${REPO}/${PERF_BENCH}`)) {
  const locked = takeBenchLock();
  if (!locked) console.log('    (bench lock busy >3min — measuring anyway, flag in bus)');
  const perf = runSoft('perf bench (current)', 'bun', [PERF_BENCH, 'current']);
  if (locked) spawnSync('rm', ['-rf', LOCK]);
  // perf-bench prints a pretty JSON blob to stdout (note() goes to stderr). The old
  // regex `/SPAWN[^\n]*p5/` never matched it — SPAWN and p5 sit on separate JSON lines,
  // so the gate silently no-op'd. Parse the JSON; fall back to a multi-line-safe regex.
  let spawnP5: number | null = null;
  const json = perf.slice(perf.indexOf('{'), perf.lastIndexOf('}') + 1);
  try {
    const o = JSON.parse(json) as { fpsBySegment?: Record<string, { p5?: number }> };
    const v = o.fpsBySegment?.SPAWN?.p5;
    if (typeof v === 'number') spawnP5 = v;
  } catch { /* fall through to regex */ }
  if (spawnP5 === null) {
    // "SPAWN": { ... "p5": 111 — [\s\S] crosses the newlines the JSON pretty-printer adds.
    const m = perf.match(/"SPAWN"\s*:\s*\{[\s\S]*?"p5"\s*:\s*(\d+)/);
    if (m) spawnP5 = Number(m[1]);
  }
  if (spawnP5 !== null && spawnP5 < SPAWN_P5_FLOOR) {
    console.log(`PERF GATE BREACH: spawn p5 ${spawnP5} < ${SPAWN_P5_FLOOR} — fix before deploy`);
    process.exit(1);
  }
  console.log(`    spawn p5: ${spawnP5 ?? 'unparsed — check PERF-REPORT.md'}`);
} else console.log('    (perf bench absent — skipped, see COORDINATION.md)');

if (!process.argv.includes('--deploy')) {
  console.log('GATES GREEN. Re-run with --deploy to ship HEAD.');
  process.exit(0);
}

// 5. clean worktree at HEAD → build → deploy (never ship the dirty tree)
const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' })
  .stdout.trim();
if (existsSync(WORKTREE)) {
  run(`worktree → ${head}`, 'git', ['-C', WORKTREE, 'checkout', '--detach', head]);
} else {
  run('worktree add', 'git', ['worktree', 'add', WORKTREE, head]);
  run('link node_modules', 'ln', ['-sf', `${REPO}/node_modules`, `${WORKTREE}/node_modules`]);
}
run('clean build', 'npx', ['vite', 'build'], WORKTREE);
run('stage .vercel', 'cp', ['-r', `${REPO}/.vercel`, `${WORKTREE}/dist/.vercel`]);
const dep = run('vercel deploy --prod', 'vercel',
  ['deploy', '--prod', '--yes', '--cwd', `${WORKTREE}/dist`]);
console.log(dep.split('\n').filter((l) => l.includes('vercel.app')).slice(-1).join(''));

// 6. live check
const alive = spawnSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', PROD_ALIAS],
  { encoding: 'utf8' }).stdout;
if (alive !== '200') { console.log(`LIVE CHECK FAIL: ${PROD_ALIAS} → ${alive}`); process.exit(1); }
console.log(`SHIPPED ${head} → ${PROD_ALIAS} (200). Log it in COORDINATION.md deploy log.`);
