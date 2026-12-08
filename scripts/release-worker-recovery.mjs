import { setTimeout as wait } from 'node:timers/promises';
import { PrismaClient, emailFor, fixtureId, releasePassword } from './release-fixtures.mjs';

async function eventually(check) {
  for (let i = 0; i < 100; i++) {
    const result = await check();
    if (result) return result;
    await wait(300);
  }
  throw new Error('Timed out waiting for the worker recovery fixture');
}

export async function verifyWorkerRecovery({ dbUrl, origin, stopWorker, startWorker }) {
  const db = new PrismaClient({ datasourceUrl: dbUrl });
  async function http(path, token, method = 'GET', body) {
    const res = await fetch(origin + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`Recovery fixture API returned ${res.status} for ${path}`);
    return res.json();
  }
  try {
    const login = await http('/v1/auth/login', undefined, 'POST', {
      email: emailFor(0, 'OWNER'),
      password: releasePassword(),
    });
    const tenantId = fixtureId('tenant', 0);
    const taskId = fixtureId('task', 0, 0, 7);
    async function mutate(label) {
      const task = await http('/v1/tasks/' + taskId, login.accessToken);
      const startedAt = new Date();
      await http('/v1/tasks/' + taskId, login.accessToken, 'PATCH', {
        version: task.version,
        description: `${label} ${startedAt.toISOString()}`,
      });
      const event = await eventually(() =>
        db.outboxEvent.findFirst({
          where: {
            tenantId,
            aggregateId: taskId,
            eventType: 'task.updated',
            createdAt: { gte: startedAt },
            publishedAt: { not: null },
          },
        }),
      );
      return {
        event,
        marker: { tenantId, eventId: event.eventId, consumerGroup: 'nexora-worker-tasks' },
      };
    }
    const warmup = await mutate('Worker recovery warmup');
    await eventually(() => db.processedEvent.findFirst({ where: warmup.marker }));
    await wait(500);
    await stopWorker();
    const { event, marker } = await mutate('Worker crash recovery marker');
    if (await db.processedEvent.count({ where: marker }))
      throw new Error('A competing worker consumed the recovery fixture');
    await startWorker();
    const processed = await eventually(() => db.processedEvent.findFirst({ where: marker }));
    const count = await db.processedEvent.count({ where: marker });
    if (count !== 1) throw new Error('Expected exactly one processed marker');
    return {
      killedWorker: true,
      publishedDuringOutage: true,
      processedAfterRestart: count,
      elapsedMs: processed.processedAt.getTime() - event.createdAt.getTime(),
    };
  } finally {
    await db.$disconnect();
  }
}
