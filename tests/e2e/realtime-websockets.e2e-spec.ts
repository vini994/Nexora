import { WORKSPACE_EVENT_NAME, WorkspaceEventSchema } from '@nexora/contracts';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { io as Client, type Socket as ClientSocket } from 'socket.io-client';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://nexora:nexora_dev_password@localhost:5432/nexora?schema=public';
process.env.REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
process.env.JWT_SECRET = 'e2e-jwt-secret-at-least-32-characters-long';
process.env.JWT_ISSUER = 'nexora-api';
process.env.JWT_AUDIENCE = 'nexora-clients';
delete process.env.KAFKA_BROKERS;

import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { PrismaService } from '@nexora/database';
import { RedisService } from '@nexora/redis';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { RealtimeModule } from '../../apps/realtime/src/realtime.module';
import { RedisIoAdapter } from '../../apps/realtime/src/redis-io.adapter';

describe('Phase 4: Realtime WebSockets, Presence & Redis Pub/Sub (Integration / E2E)', () => {
  let apiApp: ReturnType<TestingModule['createNestApplication']>;
  let realtimeApp1: ReturnType<TestingModule['createNestApplication']>;
  let realtimeApp2: ReturnType<TestingModule['createNestApplication']>;

  let prisma: PrismaService;
  let redis: RedisService;

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `ws-ownera.${runId}@nexora.dev`;
  const ownerBEmail = `ws-ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let ownerBToken = '';

  let tenantAId = '';
  let tenantBId = '';
  let projectAId = '';
  let taskAId = '';

  let wsPort1: number;
  let wsPort2: number;

  beforeAll(async () => {
    // 1. Initialize API application
    const apiModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    apiApp = apiModule.createNestApplication();
    const env = apiApp.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(apiApp, env);
    await apiApp.init();

    prisma = apiApp.get(PrismaService);

    // Setup Tenants, Users, Projects, Tasks
    const regA = await request(apiApp.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerAEmail,
        password: 'Password123!',
        name: 'WS Owner A',
        tenantName: `WS Tenant A ${runId}`,
      })
      .expect(201);

    ownerAToken = regA.body.accessToken;
    tenantAId = regA.body.activeTenant.id;

    const projRes = await request(apiApp.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('x-tenant-id', tenantAId)
      .send({ name: 'Realtime Project' })
      .expect(201);
    projectAId = projRes.body.id;

    const taskRes = await request(apiApp.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('x-tenant-id', tenantAId)
      .send({ projectId: projectAId, title: 'Realtime Task' })
      .expect(201);
    taskAId = taskRes.body.id;

    const regB = await request(apiApp.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerBEmail,
        password: 'Password123!',
        name: 'WS Owner B',
        tenantName: `WS Tenant B ${runId}`,
      })
      .expect(201);

    ownerBToken = regB.body.accessToken;
    tenantBId = regB.body.activeTenant.id;

    // 2. Initialize Realtime App Instance 1
    const realtimeModule1 = await Test.createTestingModule({
      imports: [RealtimeModule],
    }).compile();

    realtimeApp1 = realtimeModule1.createNestApplication();
    redis = realtimeApp1.get(RedisService);
    const adapter1 = new RedisIoAdapter(realtimeApp1, redis);
    await adapter1.connectToRedis();
    realtimeApp1.useWebSocketAdapter(adapter1);
    await realtimeApp1.listen(0);
    const addr1 = realtimeApp1.getHttpServer().address();
    wsPort1 = typeof addr1 === 'object' && addr1 ? addr1.port : 8001;

    // 3. Initialize Realtime App Instance 2 (Simulating multi-node cluster)
    const realtimeModule2 = await Test.createTestingModule({
      imports: [RealtimeModule],
    }).compile();

    realtimeApp2 = realtimeModule2.createNestApplication();
    const adapter2 = new RedisIoAdapter(realtimeApp2, redis);
    await adapter2.connectToRedis();
    realtimeApp2.useWebSocketAdapter(adapter2);
    await realtimeApp2.listen(0);
    const addr2 = realtimeApp2.getHttpServer().address();
    wsPort2 = typeof addr2 === 'object' && addr2 ? addr2.port : 8002;
  });

  afterAll(async () => {
    await realtimeApp1.close();
    await realtimeApp2.close();
    await apiApp.close();
  });

  describe('WebSocket Authentication & Tenant Boundary', () => {
    it('should reject connection without valid token', (done) => {
      const client = Client(`http://localhost:${wsPort1}`, {
        transports: ['websocket'],
        reconnection: false,
      });

      client.on('error', (err: { code: string }) => {
        expect(err.code).toBe('UNAUTHORIZED');
      });

      client.on('disconnect', () => {
        done();
      });
    });

    it('should reject connection if tenant ID is mismatched or invalid', (done) => {
      const client = Client(`http://localhost:${wsPort1}`, {
        transports: ['websocket'],
        auth: {
          token: ownerAToken,
          tenantId: '00000000-0000-0000-0000-000000000000',
        },
        reconnection: false,
      });

      client.on('error', (err: { code: string }) => {
        expect(err.code).toBe('UNAUTHORIZED');
      });

      client.on('disconnect', () => {
        done();
      });
    });

    it('should successfully authenticate and connect with valid credentials', (done) => {
      const client = Client(`http://localhost:${wsPort1}`, {
        transports: ['websocket'],
        auth: {
          token: ownerAToken,
          tenantId: tenantAId,
        },
        reconnection: false,
      });

      client.on('authenticated', (data: { tenantId: string }) => {
        expect(data.tenantId).toBe(tenantAId);
        client.disconnect();
        done();
      });
    });
  });

  describe('Authorization & Subscriptions', () => {
    let clientA: ClientSocket;
    let clientB: ClientSocket;

    beforeEach((done) => {
      let readyCount = 0;
      const checkDone = () => {
        readyCount++;
        if (readyCount === 2) done();
      };

      clientA = Client(`http://localhost:${wsPort1}`, {
        transports: ['websocket'],
        auth: { token: ownerAToken, tenantId: tenantAId },
      });
      clientA.on('authenticated', checkDone);

      clientB = Client(`http://localhost:${wsPort2}`, {
        transports: ['websocket'],
        auth: { token: ownerBToken, tenantId: tenantBId },
      });
      clientB.on('authenticated', checkDone);
    });

    afterEach(() => {
      if (clientA?.connected) clientA.disconnect();
      if (clientB?.connected) clientB.disconnect();
    });

    it('disconnects an established session when its membership is suspended', async () => {
      const membership = await prisma.membership.findFirstOrThrow({
        where: { tenantId: tenantAId, role: 'OWNER' },
      });
      try {
        await prisma.membership.update({
          where: { id: membership.id },
          data: { status: 'SUSPENDED' },
        });
        const disconnected = new Promise<void>((resolve) =>
          clientA.once('disconnect', () => resolve()),
        );
        clientA.emit('heartbeat', {});
        await disconnected;
      } finally {
        await prisma.membership.update({
          where: { id: membership.id },
          data: { status: membership.status },
        });
      }
    });

    it('should forbid cross-tenant project subscription', (done) => {
      // Client B (Tenant B) attempts to subscribe to Project A (Tenant A)
      clientB.emit('subscribe:project', { projectId: projectAId }, (res: { error?: string }) => {
        expect(res.error).toBe('FORBIDDEN');
        done();
      });
    });

    it('should allow authorized tenant user to subscribe to project and task channels', (done) => {
      clientA.emit('subscribe:project', { projectId: projectAId }, (res: { status?: string }) => {
        expect(res.status).toBe('subscribed');

        clientA.emit('subscribe:task', { taskId: taskAId }, (taskRes: { status?: string }) => {
          expect(taskRes.status).toBe('subscribed');
          done();
        });
      });
    });
  });

  describe('Presence Foundation & TTL Heartbeat', () => {
    it('should record presence in Redis with TTL and support heartbeats', (done) => {
      const client = Client(`http://localhost:${wsPort1}`, {
        transports: ['websocket'],
        auth: { token: ownerAToken, tenantId: tenantAId },
      });

      client.on('authenticated', (authData: { userId: string }) => {
        client.emit(
          'heartbeat',
          { status: 'AWAY', activeResource: { type: 'TASK', id: taskAId } },
          async (res: { status: string; presence: { status: string } }) => {
            expect(res.status).toBe('ok');
            expect(res.presence.status).toBe('AWAY');

            // Verify stored in Redis directly (NOT in PostgreSQL)
            const redisKey = `presence:${tenantAId}:${authData.userId}`;
            const stored = await redis.get(redisKey);
            expect(stored).not.toBeNull();
            const parsed = JSON.parse(stored!);
            expect(parsed.status).toBe('AWAY');
            expect(parsed.activeResource.id).toBe(taskAId);

            client.disconnect();
            done();
          },
        );
      });
    });
  });

  describe('Multi-Instance Realtime Sync via Redis Pub/Sub', () => {
    it('should deliver task update from API through Redis to clients on multiple realtime instances', (done) => {
      // Client 1 connects to Instance 1
      const client1 = Client(`http://localhost:${wsPort1}`, {
        transports: ['websocket'],
        auth: { token: ownerAToken, tenantId: tenantAId },
      });

      // Client 2 connects to Instance 2
      const client2 = Client(`http://localhost:${wsPort2}`, {
        transports: ['websocket'],
        auth: { token: ownerAToken, tenantId: tenantAId },
      });

      let client1Received = false;
      let client2Received = false;
      let versionedReceived = false;

      const verifyDone = () => {
        if (client1Received && client2Received && versionedReceived) {
          client1.disconnect();
          client2.disconnect();
          done();
        }
      };

      let readyCount = 0;
      const onClientReady = async () => {
        readyCount++;
        if (readyCount === 2) {
          // Trigger task update via REST API
          const taskBefore = await prisma.task.findUniqueOrThrow({ where: { id: taskAId } });
          await request(apiApp.getHttpServer())
            .patch(`/v1/tasks/${taskAId}`)
            .set('Authorization', `Bearer ${ownerAToken}`)
            .set('x-tenant-id', tenantAId)
            .send({ title: 'Realtime Updated Title', version: taskBefore.version })
            .expect(200);
        }
      };

      client1.on('authenticated', () => {
        client1.emit('subscribe:task', { taskId: taskAId }, () => {
          void onClientReady();
        });
      });

      client2.on('authenticated', () => {
        client2.emit('subscribe:task', { taskId: taskAId }, () => {
          void onClientReady();
        });
      });

      client2.on(WORKSPACE_EVENT_NAME, (raw: unknown) => {
        const event = WorkspaceEventSchema.parse(raw);
        if (event.type !== 'task.updated' || event.resourceId !== taskAId) return;
        expect(event.tenantId).toBe(tenantAId);
        expect(event.resourceVersion).toBeGreaterThan(1);
        versionedReceived = true;
        verifyDone();
      });

      client1.on('task.updated', (data: { id: string; title: string }) => {
        if (data.id === taskAId) {
          expect(data.title).toBe('Realtime Updated Title');
          client1Received = true;
          verifyDone();
        }
      });

      client2.on('task.updated', (data: { id: string; title: string }) => {
        if (data.id === taskAId) {
          expect(data.title).toBe('Realtime Updated Title');
          client2Received = true;
          verifyDone();
        }
      });
    });

    it('should deliver comment created from API to clients subscribed across instances', (done) => {
      const clientOnInstance2 = Client(`http://localhost:${wsPort2}`, {
        transports: ['websocket'],
        auth: { token: ownerAToken, tenantId: tenantAId },
      });

      clientOnInstance2.on('authenticated', () => {
        clientOnInstance2.emit('subscribe:task', { taskId: taskAId }, async () => {
          // Send comment via API
          await request(apiApp.getHttpServer())
            .post('/v1/comments')
            .set('Authorization', `Bearer ${ownerAToken}`)
            .set('x-tenant-id', tenantAId)
            .send({
              entityType: 'TASK',
              entityId: taskAId,
              content: 'Realtime live comment',
            })
            .expect(201);
        });
      });

      clientOnInstance2.on('comment.created', (data: { content: string; entityId: string }) => {
        if (data.entityId === taskAId) {
          expect(data.content).toBe('Realtime live comment');
          clientOnInstance2.disconnect();
          done();
        }
      });
    });
  });
});
