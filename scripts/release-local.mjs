import { pathToFileURL } from 'node:url';
import { verifyAuthorization } from './release-authorization.mjs';
import { verifyWorkerRecovery } from './release-worker-recovery.mjs';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { localApi, releaseDatabase } from './release-fixtures.mjs';

const origin = localApi(process.env.RELEASE_API_ORIGIN);
const url = new URL(origin);
if (url.protocol !== 'http:' || !url.port) throw new Error('Set an explicit local HTTP port');
const dbConfig = new URL(releaseDatabase(process.env.RELEASE_DATABASE_URL));
const poolSize = Number(
  process.env.RELEASE_POOL_SIZE ?? dbConfig.searchParams.get('connection_limit') ?? 10,
);
if (!Number.isInteger(poolSize) || poolSize < 1 || poolSize > 100)
  throw new Error('Invalid RELEASE_POOL_SIZE');
dbConfig.searchParams.set('connection_limit', String(poolSize));
const db = dbConfig.toString();
const redis = new URL(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
const kafka = process.env.KAFKA_BROKERS ?? 'localhost:9092';
if (
  !['redis:', 'rediss:'].includes(redis.protocol) ||
  !['localhost', '127.0.0.1', '[::1]'].includes(redis.hostname) ||
  !kafka.split(',').every((broker) => /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(broker))
) {
  throw new Error('Use local Redis and Kafka for release validation');
}
const env = {
  NODE_ENV: 'development',
  DATABASE_URL: db,
  REDIS_URL: redis.toString(),
  KAFKA_BROKERS: kafka,
  API_PORT: url.port,
  REALTIME_PORT: String(Number(url.port) + 1),
  JWT_SECRET: randomBytes(48).toString('hex'),
  LOG_LEVEL: 'error',
  RATE_LIMIT_MAX: '100000',
  DATABASE_POOL_SIZE: String(poolSize),
  STORAGE_DRIVER: 'memory',
  SWAGGER_ENABLED: 'true',
  LLM_PROVIDER: 'local',
  EMBEDDING_PROVIDER: 'deterministic',
  EMBEDDING_DIMENSIONS: '1536',
  BILLING_PROVIDER: 'local',
  RELEASE_DATABASE_URL: db,
  RELEASE_API_ORIGIN: origin,
  RELEASE_PASSWORD: process.env.RELEASE_PASSWORD,
  RELEASE_CONCURRENCY: process.env.RELEASE_CONCURRENCY,
  RELEASE_ITERATIONS: process.env.RELEASE_ITERATIONS,
  RELEASE_SEARCH_PROFILE: process.env.RELEASE_SEARCH_PROFILE,
  RELEASE_REPORT_PATH: process.env.RELEASE_REPORT_PATH,
  Path: process.env.Path ?? process.env.PATH,
  SystemRoot: process.env.SystemRoot,
};
const runtimeDirectory = await mkdtemp(join(tmpdir(), 'nexora21-runtime-'));
const children = [];
function launch(file, cwd = runtimeDirectory, args = []) {
  const apiProfiler =
    file === 'apps/api/dist/main.js' && env.RELEASE_SEARCH_PROFILE
      ? ['--import', pathToFileURL(resolve('scripts/release-search-profile.mjs')).href]
      : [];
  const child = spawn(process.execPath, [...apiProfiler, resolve(file), ...args], {
    env,
    cwd,
    stdio: 'inherit',
  });
  children.push(child);
  const result = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
  return { child, result };
}
function stop() {
  for (const child of children) if (child.exitCode === null) child.kill();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  const alreadyListening = await fetch(origin + '/health/live', {
    signal: AbortSignal.timeout(1000),
  }).then(
    () => true,
    () => false,
  );
  if (alreadyListening) throw new Error('A service is already listening on RELEASE_API_ORIGIN');
  const api = launch('apps/api/dist/main.js');
  const apiOnly = process.argv.includes('--authorization');
  const worker = apiOnly ? null : launch('apps/worker/dist/main.js');
  const socket = apiOnly ? null : launch('apps/realtime/dist/main.js');
  const online = [api, worker, socket].filter(Boolean);
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (online.some(({ child }) => child.exitCode !== null))
      throw new Error('Local backend process exited during startup');
    ready = await fetch(origin + '/health/ready', { signal: AbortSignal.timeout(1000) }).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) break;
    await delay(1000);
  }
  if (!ready) throw new Error('API failed readiness');
  process.stdout.write(`API ${origin}${socket ? ', realtime on port ' + env.REALTIME_PORT : ''}\n`);
  const coldSearch = process.argv.includes('--cold-search');
  if (process.argv.includes('--benchmark') || coldSearch) {
    const benchmark = launch(
      'scripts/release-benchmark.mjs',
      process.cwd(),
      coldSearch ? ['--cold-search'] : [],
    );
    process.exitCode = await Promise.race([
      benchmark.result,
      ...online.map(({ result }) => result.then(() => 1)),
    ]);
  } else if (process.argv.includes('--authorization')) {
    const result = await verifyAuthorization(origin);
    process.stdout.write(JSON.stringify(result) + '\n');
  } else if (process.argv.includes('--worker-recovery')) {
    const result = await verifyWorkerRecovery({
      dbUrl: db,
      origin,
      async stopWorker() {
        worker.child.kill('SIGKILL');
        await worker.result;
      },
      startWorker() {
        launch('apps/worker/dist/main.js');
      },
    });
    process.stdout.write(JSON.stringify(result) + '\n');
  } else {
    process.exitCode = await Promise.race(online.map(({ result }) => result));
  }
} finally {
  stop();
}
