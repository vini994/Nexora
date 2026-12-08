import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient, fixtureId, releaseDatabase } from './release-fixtures.mjs';

const baselineMigrations = '20261207030000_phase20_read_models';
const empty = releaseDatabase(process.env.RELEASE_EMPTY_DATABASE_URL);
const populated = releaseDatabase(process.env.RELEASE_UPGRADE_DATABASE_URL);
if (new URL(empty).pathname === new URL(populated).pathname)
  throw new Error('Use two distinct empty release databases');
const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
const schema = resolve('prisma/schema.prisma');
const baseline = await mkdtemp(join(tmpdir(), 'nexora21-migration-'));
const migrations = await readdir('prisma/migrations');
await cp('prisma/schema.prisma', join(baseline, 'schema.prisma'));
await cp('prisma/migrations', join(baseline, 'migrations'), {
  recursive: true,
  filter: (source) => {
    const name = source.split(/[\\/]/).at(-1);
    return !/^\d+_/.test(name) || name < baselineMigrations;
  },
});

function migrate(url, source) {
  const result = spawnSync(process.execPath, [cli, 'migrate', 'deploy', '--schema', source], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Migration deploy failed');
}

async function checkEmpty(db) {
  const [row] = await db.$queryRaw`
    SELECT count(*)::int AS tables FROM pg_tables WHERE schemaname='public'
  `;
  if (row.tables) throw new Error('Migration rehearsal requires a fresh database for each leg');
}

async function verify(db, expected) {
  const [row] = await db.$queryRaw`
    SELECT count(*)::int AS applied
      FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  `;
  if (row.applied !== expected) throw new Error('Unexpected applied migration count');
  return row.applied;
}

const clean = new PrismaClient({ datasourceUrl: empty });
const upgrade = new PrismaClient({ datasourceUrl: populated });
try {
  await checkEmpty(clean);
  await checkEmpty(upgrade);
  const migrationCount = migrations.filter((name) => /^\d+_/.test(name)).length;
  migrate(empty, schema);
  const emptyApplied = await verify(clean, migrationCount);

  migrate(populated, join(baseline, 'schema.prisma'));
  const baselineApplied = await verify(
    upgrade,
    migrations.filter((name) => /^\d+_/.test(name) && name < baselineMigrations).length,
  );
  const tenant = fixtureId('migration', 'tenant');
  const user = fixtureId('migration', 'user');
  const project = fixtureId('migration', 'project');
  const task = fixtureId('migration', 'milestone-task');
  const plain = fixtureId('migration', 'regular-task');
  const plan = fixtureId('migration', 'plan');
  const result = JSON.stringify({ projectId: project, milestoneTaskIds: { launch: task } });
  await upgrade.$transaction(async (tx) => {
    await tx.$executeRaw`INSERT INTO tenants(id,name,slug,updated_at) VALUES (${tenant}::uuid,'Migration rehearsal','release21-upgrade',now())`;
    await tx.$executeRaw`INSERT INTO users(id,email,name,password_hash,updated_at) VALUES (${user}::uuid,'upgrade-fixture@example.test','Migration user','disabled',now())`;
    await tx.$executeRaw`INSERT INTO projects(id,tenant_id,owner_id,created_by,name,slug,updated_at)
       VALUES (${project}::uuid,${tenant}::uuid,${user}::uuid,${user}::uuid,'Launch','upgrade-launch',now())`;
    await tx.$executeRaw`INSERT INTO tasks(id,tenant_id,project_id,created_by,title,updated_at)
       VALUES (${task}::uuid,${tenant}::uuid,${project}::uuid,${user}::uuid,'Launch milestone',now()),
              (${plain}::uuid,${tenant}::uuid,${project}::uuid,${user}::uuid,'Regular task',now())`;
    await tx.$executeRaw`INSERT INTO project_plans(id,tenant_id,requester_id,submission,applied_version,result)
       VALUES (${plan}::uuid,${tenant}::uuid,${user}::uuid,'{}'::jsonb,1,${result}::jsonb)`;
  });

  migrate(populated, schema);
  const upgradedApplied = await verify(upgrade, migrationCount);
  const rows = await upgrade.task.findMany({
    where: { id: { in: [task, plain] }, tenantId: tenant, projectId: project },
    select: { id: true, title: true, isMilestone: true },
  });
  if (
    rows.length !== 2 ||
    !rows.find((row) => row.id === task && row.isMilestone && row.title === 'Launch milestone') ||
    !rows.find((row) => row.id === plain && !row.isMilestone && row.title === 'Regular task')
  )
    throw new Error('Upgrade failed data preservation or milestone backfill');
  migrate(populated, schema);
  process.stdout.write(
    JSON.stringify({
      emptyApplied,
      baselineApplied,
      upgradedApplied,
      preservedTasks: rows.length,
      milestoneBackfilled: true,
      replayNoop: true,
    }) + '\n',
  );
} finally {
  await Promise.all([clean.$disconnect(), upgrade.$disconnect()]);
}
