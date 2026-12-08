import { writeFile } from 'node:fs/promises';
import { cpus, platform, release, totalmem } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import {
  fromApi,
  PrismaClient,
  emailFor,
  fixtureId,
  localApi,
  probeFor,
  releaseDatabase,
  releasePassword,
} from './release-fixtures.mjs';

const { DeterministicEmbeddingProvider } = fromApi('@nexora/search');

function integer(name, fallback, max) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > max) throw new Error(`Invalid ${name}`);
  return value;
}
function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return Object.fromEntries(
    [50, 95, 99].map((p) => [
      `p${p}`,
      sorted.length ? Number(sorted[Math.ceil((p / 100) * sorted.length) - 1].toFixed(2)) : null,
    ]),
  );
}
const origin = localApi(process.env.RELEASE_API_ORIGIN);
const concurrency = integer('RELEASE_CONCURRENCY', 8, 64);
const iterations = integer('RELEASE_ITERATIONS', 25, 400);
const db = new PrismaClient({ datasourceUrl: releaseDatabase(process.env.RELEASE_DATABASE_URL) });
const password = releasePassword();
const output = process.env.RELEASE_REPORT_PATH ?? 'release-benchmark.local.json';
process.env.NODE_ENV = 'test';

async function request(path, token, options = {}) {
  const started = performance.now();
  const res = await fetch(origin + path, {
    method: options.body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = await res.json();
  return { status: res.status, body, elapsed: performance.now() - started };
}

async function counters() {
  const [snapshot] = await db.$queryRaw`
    SELECT current_setting('max_connections')::int AS max_connections,
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend') AS connections,
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND pid<>pg_backend_pid()) AS active,
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock') AS lock_waits,
      blks_read::float8, blks_hit::float8, xact_commit::float8, xact_rollback::float8,
      temp_bytes::float8, deadlocks::float8
    FROM pg_stat_database WHERE datname=current_database()
  `;
  return snapshot;
}
const workloads = ['search', 'workspace', 'project', 'impact', 'mutation'];
const scenarios = [...workloads, 'mixed'];
const searchPath = (query, projectId, mode = 'hybrid') =>
  '/v1/search?' +
  new URLSearchParams({
    query,
    mode,
    limit: '10',
    ...(projectId ? { projectId } : {}),
  });
const tenantIds = Array.from({ length: 4 }, (_, t) => fixtureId('tenant', t));
let runStarted;
const mutationIds = Array.from({ length: concurrency }, (_, worker) =>
  fixtureId('task', worker % 4, 0, 10 + worker),
);
const report = {
  recordedAt: new Date().toISOString(),
  concurrency,
  iterations,
  loadModel: 'closed-loop, no client pacing',
  host: {
    platform: platform(),
    osRelease: release(),
    node: process.version,
    cpu: cpus()[0]?.model,
    logicalCpus: cpus().length,
    ramBytes: totalmem(),
  },
  targetSearchP95Ms: 1000,
  scenarios: {},
  searchQuality: [],
  database: {},
  worker: {},
};
async function recordDataset() {
  const [dataset] = await db.$queryRaw`
    SELECT
      (SELECT count(*)::int FROM projects WHERE tenant_id=ANY(${tenantIds}::uuid[])) AS projects,
      (SELECT count(*)::int FROM tasks WHERE tenant_id=ANY(${tenantIds}::uuid[])) AS tasks,
      (SELECT count(*)::int FROM comments WHERE tenant_id=ANY(${tenantIds}::uuid[])) AS comments,
      (SELECT count(*)::int FROM documents WHERE tenant_id=ANY(${tenantIds}::uuid[])) AS documents,
      (SELECT count(*)::int FROM meetings WHERE tenant_id=ANY(${tenantIds}::uuid[])) AS meetings,
      (SELECT count(*)::int FROM document_chunks WHERE tenant_id=ANY(${tenantIds}::uuid[]) AND embedding_vector IS NOT NULL) AS vectors
  `;
  const { vectors, ...counts } = dataset;
  const searchable = Object.values(counts).reduce((a, b) => a + b, 0);
  report.dataset = { ...dataset, searchable };
  if (searchable < 100_000 || vectors < 4_000) throw new Error('Seed the benchmark profile first');
}

async function run() {
  const coldSearch = process.argv.includes('--cold-search');
  if (!coldSearch) await recordDataset();
  const credentials = await Promise.all(
    tenantIds.map(async (_, t) => {
      const result = await request('/v1/auth/login', undefined, {
        body: { email: emailFor(t, 'OWNER'), password },
      });
      if (
        result.status !== 200 ||
        !result.body.accessToken ||
        result.body.activeTenant?.id !== tenantIds[t]
      )
        throw new Error(`Benchmark login failed with status ${result.status}`);
      return result.body.accessToken;
    }),
  );
  if (coldSearch) {
    const before = await counters();
    const started = performance.now();
    const samples = await Promise.all(
      credentials.flatMap((token, tenant) => [
        request(searchPath('rollout'), token),
        request(searchPath(probeFor(tenant, 1)), token),
      ]),
    );
    const ok = samples.filter(({ status }) => status === 200);
    report.coldSearch = {
      requests: samples.length,
      latencyMs: stats(ok.map(({ elapsed }) => elapsed)),
      requestsPerSecond: samples.length / ((performance.now() - started) / 1000),
      errorRate: (samples.length - ok.length) / samples.length,
    };
    const after = await counters();
    report.coldSearch.databaseDelta = {
      blksRead: after.blks_read - before.blks_read,
      blksHit: after.blks_hit - before.blks_hit,
    };
    if (ok.length !== samples.length) process.exitCode = 1;
    await recordDataset();
    return;
  }
  const versions = await Promise.all(
    mutationIds.map(async (id, worker) => {
      const res = await request('/v1/tasks/' + id, credentials[worker % 4]);
      if (res.status !== 200 || !Number.isInteger(res.body.version))
        throw new Error('Unable to read fixture task version');
      return res.body.version;
    }),
  );
  runStarted = new Date();
  async function exercise(kind, worker, i) {
    const t = worker % 4;
    const projectId = fixtureId('project', t, i % 20);
    const token = credentials[t];
    if (kind === 'search')
      return request(searchPath(i % 2 ? probeFor(t, i % 20) : 'rollout'), token);
    if (kind === 'workspace') return request('/v1/dashboards/tenant?limit=20', token);
    if (kind === 'project') return request('/v1/dashboards/projects/' + projectId, token);
    if (kind === 'impact')
      return request('/v1/tasks/' + fixtureId('task', t, i % 20, 0) + '/impact', token);
    const response = await request('/v1/tasks/' + mutationIds[worker], token, {
      method: 'PATCH',
      body: { version: versions[worker], description: 'Release benchmark revision ' + (i % 20) },
    });
    if (response.status === 200) versions[worker] = response.body.version;
    return response;
  }
  for (let worker = 0; worker < concurrency; worker++)
    await exercise(workloads[worker % 4], worker, worker);
  for (const scenario of scenarios) {
    const before = await counters();
    const samples = [];
    const dbSamples = [];
    let inProgress = true;
    const sampler = (async () => {
      while (inProgress) {
        dbSamples.push(await counters());
        await wait(250);
      }
    })();
    const started = performance.now();
    await Promise.all(
      Array.from({ length: concurrency }, async (_, worker) => {
        for (let i = 0; i < iterations; i++) {
          const operation =
            scenario === 'mixed' ? workloads[(worker + i) % workloads.length] : scenario;
          const time = performance.now();
          try {
            const result = await exercise(operation, worker, i);
            samples.push({
              status: result.status,
              elapsed: result.elapsed,
              operation,
              cohort: i % 2 ? 'varied' : 'common',
            });
          } catch {
            samples.push({
              status: 0,
              elapsed: performance.now() - time,
              operation,
              cohort: i % 2 ? 'varied' : 'common',
            });
          }
        }
      }),
    );
    const elapsed = (performance.now() - started) / 1000;
    inProgress = false;
    await sampler;
    const after = await counters();
    const status = {};
    for (const item of samples) status[item.status] = (status[item.status] ?? 0) + 1;
    const ok = samples.filter((item) => item.status >= 200 && item.status < 300);
    const delta = Object.fromEntries(
      ['blks_hit', 'blks_read', 'xact_commit', 'xact_rollback', 'temp_bytes', 'deadlocks'].map(
        (key) => [key, after[key] - before[key]],
      ),
    );
    report.scenarios[scenario] = {
      requests: samples.length,
      success: ok.length,
      seconds: Number(elapsed.toFixed(2)),
      requestsPerSecond: Number((samples.length / elapsed).toFixed(2)),
      errorRate: (samples.length - ok.length) / samples.length,
      status,
      latencyMs: stats(ok.map((item) => item.elapsed)),
      peakConnections: Math.max(...dbSamples.map((sample) => sample.connections)),
      peakActive: Math.max(...dbSamples.map((sample) => sample.active)),
      peakLockWaits: Math.max(...dbSamples.map((sample) => sample.lock_waits)),
      databaseDelta: delta,
      bufferHitRate:
        delta.blks_hit + delta.blks_read
          ? delta.blks_hit / (delta.blks_hit + delta.blks_read)
          : null,
    };
    if (scenario === 'search') {
      report.searchCohorts = Object.fromEntries(
        ['common', 'varied'].map((cohort) => {
          const group = samples.filter((sample) => sample.cohort === cohort);
          const successful = group.filter((sample) => sample.status === 200);
          return [
            cohort,
            {
              requests: group.length,
              requestsPerSecondDuringCombinedWorkload: group.length / elapsed,
              errorRate: (group.length - successful.length) / group.length,
              latencyMs: stats(successful.map((sample) => sample.elapsed)),
            },
          ];
        }),
      );
    }
    process.stdout.write(scenario + ' ' + JSON.stringify(report.scenarios[scenario]) + '\n');
  }
  for (let t = 0; t < 4; t++)
    for (const p of [0, 7, 17]) {
      const id = fixtureId('document', t, p, 0);
      const projectId = fixtureId('project', t, p);
      for (const mode of ['vector', 'hybrid']) {
        const result = await request(searchPath(probeFor(t, p), projectId, mode), credentials[t]);
        const items = Array.isArray(result.body.items) ? result.body.items : [];
        const rank = items.findIndex((item) => item.entityType === 'DOCUMENT' && item.id === id);
        report.searchQuality.push({
          tenant: t,
          project: p,
          mode,
          rank: rank < 0 ? null : rank + 1,
          status: result.status,
          wrongProjectDocuments: items.filter(
            (item) => item.entityType === 'DOCUMENT' && item.projectId !== projectId,
          ).length,
        });
      }
    }

  const embedding = await new DeterministicEmbeddingProvider().generateEmbedding(probeFor(0, 0));
  const vector = '[' + embedding.join(',') + ']';
  const plans = {};
  plans.taskKeyword = await db.$queryRaw`
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT id FROM tasks WHERE tenant_id=${tenantIds[0]}::uuid AND deleted_at IS NULL
      AND (title ILIKE '%rollout%' OR description ILIKE '%rollout%')
    ORDER BY updated_at DESC LIMIT 40
  `;
  const selective = '%' + probeFor(0, 0) + '%';
  plans.selectiveTaskKeyword = await db.$queryRaw`
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT id FROM tasks WHERE tenant_id=${tenantIds[0]}::uuid AND deleted_at IS NULL
      AND (title ILIKE ${selective} OR description ILIKE ${selective})
    ORDER BY updated_at DESC LIMIT 40
  `;
  plans.tenantVector = await db.$queryRaw`
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    WITH nearest AS MATERIALIZED (
      SELECT dc.id AS chunk_id, dc.document_id, dc.chunk_index, dc.content, dc.created_at,
             d.name, d.project_id, d.uploaded_by, dc.embedding_vector <=> (SELECT ${vector}::vector) AS distance
      FROM document_chunks dc JOIN documents d ON dc.document_id=d.id AND dc.tenant_id=d.tenant_id
      JOIN projects p ON p.id=d.project_id AND p.tenant_id=d.tenant_id AND p.deleted_at IS NULL
      WHERE dc.tenant_id=${tenantIds[0]}::uuid AND d.deleted_at IS NULL AND dc.embedding_vector IS NOT NULL
      ORDER BY distance LIMIT 40
    ) SELECT nearest.*, 1 - distance AS similarity FROM nearest ORDER BY distance
  `;
  plans.dashboardCounts = await db.$queryRaw`
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT project_id, status, count(*) FROM tasks
    WHERE tenant_id=${tenantIds[0]}::uuid AND deleted_at IS NULL AND NOT is_milestone
    GROUP BY project_id, status
  `;
  const [settings] = await db.$queryRaw`
    SELECT version() AS postgres, (SELECT extversion FROM pg_extension WHERE extname='vector') AS pgvector,
           current_setting('max_connections') AS max_connections, current_setting('shared_buffers') AS shared_buffers,
           current_setting('work_mem') AS work_mem, current_setting('hnsw.ef_search', true) AS hnsw_ef_search,
           pg_database_size(current_database())::float8 AS database_bytes
  `;
  report.database = { settings, plans };
  const stop = Date.now() + 15000;
  let events = [];
  do {
    events = await db.$queryRaw`
      SELECT EXTRACT(EPOCH FROM (o.published_at-o.created_at))::float8 * 1000 AS publish_ms,
             EXTRACT(EPOCH FROM (e.processed_at-o.created_at))::float8 * 1000 AS process_ms
      FROM outbox_events o LEFT JOIN processed_events e
        ON o.event_id=e.event_id AND e.consumer_group='nexora-worker-tasks'
      WHERE o.created_at>=${runStarted} AND o.aggregate_id=ANY(${mutationIds}::text[]) AND o.event_type='task.updated'
    `;
    if (events.length && events.every((event) => event.process_ms !== null)) break;
    await wait(350);
  } while (Date.now() < stop);
  report.worker = {
    events: events.length,
    published: events.filter((e) => e.publish_ms !== null).length,
    processed: events.filter((e) => e.process_ms !== null).length,
    publishMs: stats(events.flatMap((e) => (e.publish_ms === null ? [] : [e.publish_ms]))),
    processingMs: stats(events.flatMap((e) => (e.process_ms === null ? [] : [e.process_ms]))),
  };
  const meetsSearch =
    report.scenarios.search.latencyMs.p95 !== null &&
    report.scenarios.search.latencyMs.p95 < report.targetSearchP95Ms;
  const noErrors = scenarios.every((scenario) => report.scenarios[scenario].errorRate === 0);
  const quality = report.searchQuality.every(
    (probe) => probe.status === 200 && probe.rank === 1 && probe.wrongProjectDocuments === 0,
  );
  const converged = report.worker.events > 0 && report.worker.events === report.worker.processed;
  report.gate = { meetsSearch, noErrors, quality, converged };
  if (!Object.values(report.gate).every(Boolean)) process.exitCode = 1;
}
try {
  await run();
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(
    JSON.stringify({ output, worker: report.worker, gate: report.gate, failure: report.failure }) +
      '\n',
  );
  await db.$disconnect();
}
