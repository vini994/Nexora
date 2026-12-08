import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { fromApi, PrismaClient, releaseDatabase } from './release-fixtures.mjs';

const { validateEnv } = fromApi('@nexora/config');
const { StructuredLoggerService } = fromApi('@nexora/observability');
const { createEventEnvelope, IdempotencyService, KafkaEventBus, OutboxRelayService } =
  fromApi('@nexora/events');
const { getDomainTopicForAggregate } = fromApi('@nexora/contracts');
const dbUrl = releaseDatabase(process.env.RELEASE_DATABASE_URL);
const port = Number(process.env.RELEASE_FAULT_KAFKA_PORT ?? 19092);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 9092)
  throw new Error('Choose an unused fault-test listener port distinct from the main Kafka port');
const id = randomUUID();
const name = 'nexora-release-fault-' + id;
const env = validateEnv({ NODE_ENV: 'test', KAFKA_BROKERS: '127.0.0.1:' + port });
const logger = new StructuredLoggerService({
  serviceName: 'release-broker-recovery',
  level: 'silent',
});
const db = new PrismaClient({ datasourceUrl: dbUrl });
const before = new KafkaEventBus(env, logger);
const after = new KafkaEventBus(env, logger);
let container;
let paused = false;
let tenantId;
let eventId;
const group = 'release21-interruption-' + id;
function docker(...args) {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout: 30_000 });
  if (result.error || result.status !== 0)
    throw new Error(result.error?.message ?? result.stderr.trim());
  return result.stdout.trim();
}
async function awaitBroker() {
  for (let i = 0; i < 45; i++) {
    const status = await before.checkHealth();
    if (status.status === 'up') return;
    await wait(750);
  }
  throw new Error('Disposable broker did not become ready');
}
try {
  const actual = docker(
    'run',
    '--rm',
    '--pull=never',
    '-d',
    '--name',
    name,
    '-p',
    `127.0.0.1:${port}:19092`,
    '-e',
    'KAFKA_NODE_ID=1',
    '-e',
    'KAFKA_PROCESS_ROLES=broker,controller',
    '-e',
    'KAFKA_LISTENERS=PLAINTEXT://:19092,CONTROLLER://:19093',
    '-e',
    `KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://127.0.0.1:${port}`,
    '-e',
    'KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER',
    '-e',
    'KAFKA_CONTROLLER_QUORUM_VOTERS=1@localhost:19093',
    '-e',
    'KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR=1',
    '-e',
    'KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR=1',
    '-e',
    'KAFKA_TRANSACTION_STATE_LOG_MIN_ISR=1',
    '-e',
    'KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS=0',
    'apache/kafka:3.9.0',
  );
  if (!/^[a-f0-9]{64}$/.test(actual))
    throw new Error('Docker returned an unexpected container identifier');
  container = actual;
  await awaitBroker();
  const tenant = await db.tenant.create({
    data: { name: 'Broker interruption rehearsal', slug: group },
  });
  tenantId = tenant.id;
  const envelope = createEventEnvelope({
    eventType: 'release.validation',
    aggregateType: 'RELEASE_TEST',
    aggregateId: id,
    tenantId,
    payload: { id },
  });
  eventId = envelope.eventId;
  await db.outboxEvent.create({ data: { ...envelope, occurredAt: new Date(envelope.occurredAt) } });
  const topic = getDomainTopicForAggregate(envelope.aggregateType);
  const relay = new OutboxRelayService(db, logger, before);
  const idempotency = new IdempotencyService(db, logger);
  await after.subscribeEnvelope({ topic, groupId: group, fromBeginning: true }, async (event) => {
    if (event.eventId !== eventId || event.tenantId !== tenantId) return;
    await idempotency.executeDatabaseEffect(event.eventId, group, tenantId, async (tx) => {
      await tx.auditLog.create({
        data: {
          tenantId,
          action: 'release21.broker_recovered',
          targetType: 'release',
          targetId: id,
        },
      });
    });
  });

  const startedAt = Date.now();
  docker('pause', container);
  paused = true;
  if (await relay.publishEventById(eventId))
    throw new Error('Publication succeeded while the test broker was paused');
  const pending = await db.outboxEvent.findUniqueOrThrow({ where: { eventId } });
  if (pending.retryCount !== 1 || pending.publishedAt)
    throw new Error('Expected a durable pending record after broker interruption');
  docker('unpause', container);
  paused = false;
  const interruptionMs = Date.now() - startedAt;
  const recovery = new OutboxRelayService(db, logger, after);
  let published = false;
  for (let i = 0; i < 6 && !published; i++) {
    published = await recovery.publishEventById(eventId);
    if (!published) await wait(500);
  }
  if (!published) throw new Error('Recovered broker did not accept the pending event');
  for (let i = 0; i < 120; i++) {
    if (await idempotency.isProcessed(eventId, group)) break;
    await wait(250);
  }
  const effects = await db.auditLog.count({
    where: { tenantId, action: 'release21.broker_recovered', targetId: id },
  });
  if (effects !== 1) throw new Error('Recovered broker event must produce one database effect');
  process.stdout.write(
    JSON.stringify({
      brokerPaused: true,
      interruptionMs,
      recoveredAfterMs: Date.now() - startedAt,
      pendingRetryCount: pending.retryCount,
      effects,
    }) + '\n',
  );
} finally {
  if (container && paused) docker('unpause', container);
  try {
    await Promise.allSettled([before.onModuleDestroy(), after.onModuleDestroy()]);
    if (eventId) await db.processedEvent.deleteMany({ where: { eventId, consumerGroup: group } });
    if (tenantId) await db.tenant.delete({ where: { id: tenantId } });
  } finally {
    await db.$disconnect();
    if (container) docker('rm', '-f', container);
  }
}
