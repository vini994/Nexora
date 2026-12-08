import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse, join } from 'node:path';

const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('Run pnpm release:benchmark-gate from the repository root');
const base = parse(process.env.RELEASE_REPORT_PATH ?? 'release-benchmark.local.json');
const outcomes = [];
for (let run = 1; run <= 3; run++) {
  const output = join(base.dir, `${base.name}.run-${run}${base.ext || '.json'}`);
  const result = spawnSync(process.execPath, [pnpm, 'release:local', '--benchmark'], {
    env: {
      ...process.env,
      RELEASE_CONCURRENCY: '8',
      RELEASE_ITERATIONS: '25',
      RELEASE_REPORT_PATH: output,
      RELEASE_SEARCH_PROFILE: '',
    },
    stdio: 'inherit',
  });
  let report;
  try {
    report = JSON.parse(readFileSync(output, 'utf8'));
  } catch {
    /* Reflected in the failed run. */
  }
  outcomes.push({
    run,
    output,
    passed: result.status === 0 && report?.gate?.meetsSearch === true,
    p95: report?.scenarios?.search?.latencyMs?.p95 ?? null,
  });
}
process.stdout.write(JSON.stringify({ benchmarkRuns: outcomes }) + '\n');
if (!outcomes.every((outcome) => outcome.passed)) process.exitCode = 1;
