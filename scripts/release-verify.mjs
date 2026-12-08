import { spawnSync } from 'node:child_process';
import { releaseDatabase, releasePassword } from './release-environment.mjs';

const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('Run pnpm release:verify from the repository root');
releasePassword();
const urls = Object.fromEntries(
  [
    'RELEASE_DATABASE_URL',
    'TEST_DATABASE_URL',
    'RELEASE_EMPTY_DATABASE_URL',
    'RELEASE_UPGRADE_DATABASE_URL',
  ].map((name) => [name, releaseDatabase(process.env[name])]),
);
if (new Set(Object.values(urls).map((url) => new URL(url).pathname)).size !== 4) {
  throw new Error('Use four separate release databases');
}
const testEnv = { DATABASE_URL: urls.TEST_DATABASE_URL };
const benchmarkEnv = { DATABASE_URL: urls.RELEASE_DATABASE_URL };
const checks = [
  ['prisma validate', ['exec', 'prisma', 'validate', '--schema=prisma/schema.prisma'], testEnv],
  ['prisma generate', ['prisma:generate'], testEnv],
  ['empty and populated migrations', ['release:migrations'], testEnv],
  ['migrate regression database', ['prisma:migrate:deploy'], testEnv],
  ['format', ['format:check']],
  ['lint', ['lint']],
  ['build', ['build']],
  ['typecheck', ['typecheck']],
  ['OpenAPI', ['openapi:check']],
  ['unit', ['test:unit', '--runInBand'], testEnv],
  [
    'live integration',
    ['test:integration', '--runInBand'],
    { ...testEnv, RUN_LIVE_INFRA_TESTS: 'true' },
  ],
  ['end-to-end and security', ['test:e2e', '--runInBand'], testEnv],
  ['migrate benchmark database', ['prisma:migrate:deploy'], benchmarkEnv],
  ['benchmark seed', ['release:seed', 'benchmark'], benchmarkEnv],
  ['authorization matrix', ['release:local', '--authorization'], benchmarkEnv],
  ['performance and event lag', ['release:benchmark-gate'], benchmarkEnv],
  ['isolated Kafka broker recovery', ['release:broker-recovery'], benchmarkEnv],
  ['worker process recovery', ['release:local', '--worker-recovery'], benchmarkEnv],
];
const statuses = {};
for (const [name, args, overrides] of checks) {
  process.stdout.write(`\n--- ${name} ---\n`);
  const result = spawnSync(process.execPath, [pnpm, ...args], {
    env: { ...process.env, ...urls, ...overrides },
    stdio: 'inherit',
  });
  statuses[name] = result.status === 0 ? 'PASSED' : 'FAILED';
  if (result.error) process.stderr.write(result.error.message + '\n');
}
const ready = Object.values(statuses).every((state) => state === 'PASSED');
process.stdout.write(
  JSON.stringify({ localGate: ready ? 'PASSED' : 'FAILED', checks: statuses }, null, 2) + '\n',
);
if (!ready) process.exitCode = 1;
