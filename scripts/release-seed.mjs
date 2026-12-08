import {
  PrismaClient,
  profiles,
  releaseDatabase,
  releasePassword,
  seedWorkspace,
} from './release-fixtures.mjs';

const mode = process.argv[2] ?? 'demo';
const profile = profiles[mode];
if (!Object.hasOwn(profiles, mode)) throw new Error('Choose demo or benchmark');
process.env.NODE_ENV = 'test';
const db = new PrismaClient({ datasourceUrl: releaseDatabase(process.env.RELEASE_DATABASE_URL) });
try {
  await seedWorkspace(db, profile, releasePassword());
  await db.$executeRaw`ANALYZE`;
  const counts = await db.$queryRaw`
    WITH scope AS (SELECT id FROM tenants WHERE slug LIKE 'release21-workspace-%')
    SELECT
      (SELECT count(*)::int FROM scope) AS tenants,
      (SELECT count(*)::int FROM projects WHERE tenant_id IN (SELECT id FROM scope)) AS projects,
      (SELECT count(*)::int FROM tasks WHERE tenant_id IN (SELECT id FROM scope)) AS tasks,
      (SELECT count(*)::int FROM comments WHERE tenant_id IN (SELECT id FROM scope)) AS comments,
      (SELECT count(*)::int FROM documents WHERE tenant_id IN (SELECT id FROM scope)) AS documents,
      (SELECT count(*)::int FROM meetings WHERE tenant_id IN (SELECT id FROM scope)) AS meetings,
      (SELECT count(*)::int FROM document_chunks WHERE tenant_id IN (SELECT id FROM scope) AND embedding_vector IS NOT NULL) AS vectors,
      (SELECT count(*)::int FROM task_dependencies WHERE tenant_id IN (SELECT id FROM scope)) AS edges,
      (SELECT count(*)::int FROM agent_runs WHERE tenant_id IN (SELECT id FROM scope)) AS runs
  `;
  const row = counts[0];
  const searchable = row.projects + row.tasks + row.comments + row.documents + row.meetings;
  if (mode === 'benchmark' && searchable < 100_000)
    throw new Error('Benchmark profile requires at least 100,000 searchable objects');
  process.stdout.write(JSON.stringify({ ...row, searchable }) + '\n');
} finally {
  await db.$disconnect();
}
