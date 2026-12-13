import { fork, spawn } from 'node:child_process';
import console from 'node:console';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { PrismaClient } from '@prisma/client';
import { releaseDatabase } from '../../../scripts/release-environment.mjs';

const database = new URL(releaseDatabase(process.env.DATABASE_URL));
if (!database.password || !database.pathname.startsWith('/nexora_release_phase28_demo_'))
  throw new Error('Use a dedicated Phase 28 demonstration database');

const operations = process.argv.includes('--operations');
const acceptance = process.argv.includes('--acceptance');
const redisPort = Number(process.env.PHASE28_REDIS_PORT ?? 6379);
if (!Number.isInteger(redisPort) || redisPort < 1024 || redisPort > 65535)
  throw new Error('Set PHASE28_REDIS_PORT to a local Redis port');
const kafkaPort = Number(process.env.PHASE28_KAFKA_PORT ?? 9092);
if (!Number.isInteger(kafkaPort) || kafkaPort < 1024 || kafkaPort > 65535)
  throw new Error('Set PHASE28_KAFKA_PORT to a local broker port');
const api = 'http://127.0.0.1:33280';
const realtime = 'http://127.0.0.1:33281';
const web = 'http://127.0.0.1:5288';
const run = randomUUID().slice(0, 8);
const email = 'phase28-owner-' + run + '@example.test';
const password = randomBytes(24).toString('base64url') + 'aA1!';
const env = {
  Path: process.env.Path ?? process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  NODE_ENV: 'development',
  API_PORT: '33280',
  REALTIME_PORT: '33281',
  CORS_ORIGIN: web,
  OAUTH_REDIRECT_URIS: web + '/settings/integrations',
  DATABASE_URL: database.toString(),
  REDIS_URL: 'redis://127.0.0.1:' + redisPort,
  KAFKA_BROKERS: '127.0.0.1:' + kafkaPort,
  NODE_OPTIONS: '--dns-result-order=ipv4first',
  KAFKA_CONSUMER_GROUP: 'nexora-phase28-' + run,
  JWT_SECRET: randomBytes(48).toString('hex'),
  STORAGE_DRIVER: 'memory',
  LLM_PROVIDER: 'local',
  EMBEDDING_PROVIDER: 'deterministic',
  EMAIL_PROVIDER: 'memory',
  BILLING_PROVIDER: 'local',
  LOG_LEVEL: 'info',
};
const processes = [];
const db = new PrismaClient({ datasourceUrl: database.toString() });
const browserOptions = process.env.PLAYWRIGHT_CHANNEL
  ? { channel: process.env.PLAYWRIGHT_CHANNEL }
  : {};
let browser, vite;

async function start() {
  for (const origin of [api, realtime, web]) {
    const listening = await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(
      () => true,
      () => false,
    );
    if (listening) throw new Error('Demonstration port already in use: ' + origin);
  }
  function launch(service) {
    const options = {
      env,
      cwd: resolve('test-results'),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    };
    const child =
      (operations || acceptance) && service === 'api'
        ? fork(resolve('apps/web/tests/phase-281-api.mjs'), [], {
            ...options,
            env: { ...env, NEXORA_TEST_ROOT: resolve('.') },
            stdio: [...options.stdio, 'ipc'],
          })
        : spawn(process.execPath, [resolve('apps', service, 'dist/main.js')], options);
    const record = { child, service, error: '', logs: [], ready: false };
    processes.push(record);
    child.on('error', (error) => {
      record.error = error.message;
    });
    for (const output of [child.stdout, child.stderr])
      output.on('data', (chunk) => {
        const message = String(chunk)
          .replaceAll(database.href, '[database URL]')
          .replaceAll(decodeURIComponent(database.password), '[database password]')
          .replaceAll(env.JWT_SECRET, '[JWT secret]');
        record.logs.push(message);
        if (record.logs.join('').includes('Nexora Worker started')) record.ready = true;
        if (record.logs.length > 5) record.logs.shift();
      });
  }
  async function waitFor(url) {
    let outcome = 'No response';
    try {
      await expect
        .poll(
          async () => {
            const stopped = processes.find(({ child, error }) => error || child.exitCode !== null);
            if (stopped) throw new Error(stopped.service + ' exited during startup');
            try {
              const response = await fetch(url, {
                signal: AbortSignal.timeout(5000),
                headers: { Origin: web },
              });
              outcome = 'HTTP ' + response.status;
              if (!response.ok && url.startsWith(api)) {
                const details = await response.json().catch(() => null);
                if (details?.checks)
                  outcome +=
                    ' ' +
                    JSON.stringify(
                      Object.entries(details.checks).map(([service, check]) => [
                        service,
                        check.status,
                      ]),
                    );
              }
              return response.ok;
            } catch (error) {
              outcome = error.cause?.code ?? error.message;
              return false;
            }
          },
          { timeout: 90_000 },
        )
        .toBe(true);
    } catch (error) {
      throw new Error('Readiness failed at ' + url + ' (' + outcome + ')', { cause: error });
    }
  }
  launch('api');
  await waitFor(api + '/health/ready');
  launch('worker');
  const worker = processes.find(({ service }) => service === 'worker');
  await expect
    .poll(
      () => {
        if (worker.child.exitCode !== null || worker.error)
          throw new Error('Worker exited during startup');
        return worker.ready;
      },
      { timeout: 120_000 },
    )
    .toBe(true);
  launch('realtime');
  await waitFor(realtime + '/socket.io/?EIO=4&transport=polling');
  process.env.VITE_NEXORA_API_ORIGIN = api;
  process.env.VITE_NEXORA_REALTIME_ORIGIN = realtime;
  vite = await createServer({
    root: resolve('apps/web'),
    server: { host: '127.0.0.1', port: 5288, strictPort: true },
  });
  await vite.listen();
}

async function call(path, { token, body, status = body ? 201 : 200 } = {}) {
  const response = await fetch(api + '/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      Origin: web,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status, path).toBe(status);
  return response.json();
}

function frames(page) {
  const events = [];
  page.on('websocket', (socket) => {
    if (!socket.url().startsWith('ws://127.0.0.1:33281/')) return;
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && payload.includes('workspace.event')) events.push(payload);
    });
  });
  return events;
}

async function credentials(page, register = false, address = email) {
  await page.getByLabel('Email address').fill(address);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page
    .getByRole('button', { name: register ? 'Create account' : 'Sign in', exact: true })
    .click();
}

try {
  await start();
  browser = await chromium.launch(browserOptions);
  const owner = await browser.newPage();
  await owner.goto(web + '/register');
  await owner.getByLabel('Full name').fill('Release demonstration owner');
  await credentials(owner, true);
  await expect(owner).toHaveURL(web + '/onboarding');
  await owner.getByLabel('Workspace name').fill('Product launch ' + run);
  await owner.getByRole('button', { name: 'Create and open workspace' }).click();
  await expect(owner).toHaveURL(web + '/');
  const user = await db.user.findUniqueOrThrow({
    where: { email },
    include: { memberships: { where: { status: 'ACTIVE' } } },
  });
  const tenantId = user.memberships[0].tenantId;
  console.log('PASS browser registration and workspace onboarding');

  if (acceptance) {
    const { verifyLocalAcceptance } = await import('./phase-282-acceptance.mjs');
    const child = processes.find(({ service }) => service === 'api').child;
    await verifyLocalAcceptance({ owner, browser, db, web, user, email, credentials, child });
  } else if (operations) {
    const { verifyLiveOperations } = await import('./phase-281-operations.mjs');
    const child = processes.find(({ service }) => service === 'api').child;
    await verifyLiveOperations({
      owner,
      browser,
      db,
      web,
      api,
      user,
      tenantId,
      run,
      credentials,
      child,
    });
  } else {
    await owner.goto(web + '/project-plans');
    await owner
      .getByLabel('Product brief')
      .fill(
        'Complete authentication service; then validate the customer onboarding flow; then publish release communications.',
      );
    await owner.getByRole('button', { name: 'Generate plan' }).click();
    await expect(owner).toHaveURL(/\/project-plans\/[0-9a-f-]+$/);
    const planId = new URL(owner.url()).pathname.split('/').at(-1);
    await expect(owner.getByText('Proposed changes', { exact: true })).toBeVisible({
      timeout: 60_000,
    });
    await expect(owner.getByRole('button', { name: 'Apply approved plan' })).toBeDisabled();
    expect(await db.project.count({ where: { tenantId } })).toBe(0);
    await owner.getByRole('button', { name: 'Regenerate plan' }).click();
    await expect(owner.getByRole('button', { name: 'Approve version 2' })).toBeVisible({
      timeout: 60_000,
    });
    await owner.getByRole('button', { name: 'Compare versions' }).click();
    await expect(owner.getByText('No changes', { exact: true })).toBeVisible();
    await owner.getByRole('button', { name: 'Approve version 2' }).click();
    await owner.getByRole('button', { name: 'Apply approved plan' }).click();
    const created = owner.getByRole('link', { name: 'Open created project' });
    await expect(created).toBeVisible({ timeout: 20_000 });
    const projectPath = await created.getAttribute('href');
    const projectId = projectPath.split('/').at(-1);
    expect(
      await db.projectPlan.findUniqueOrThrow({ where: { id: planId, tenantId } }),
    ).toMatchObject({
      appliedVersion: 2,
      result: expect.objectContaining({ projectId }),
    });
    const tasks = await db.task.findMany({ where: { tenantId, projectId } });
    const authentication = tasks.find(({ title }) => title === 'Complete authentication service');
    const communications = tasks.find(({ title }) => title === 'publish release communications.');
    expect(authentication).toBeDefined();
    expect(communications).toBeDefined();
    expect(await db.taskDependency.count({ where: { tenantId, sourceTask: { projectId } } })).toBe(
      2,
    );
    console.log(
      'PASS job-backed plan generation, approval and transactional project, task and DAG persistence',
    );

    const observer = await browser.newPage();
    const observerEvents = frames(observer);
    const dashboardStarted = performance.now();
    await observer.goto(web + '/login');
    await credentials(observer);
    await expect(
      observer.getByRole('link', { name: 'Projects', exact: true }).first(),
    ).toBeVisible();
    await expect(observer.getByRole('heading', { name: 'Project overview' })).toBeVisible();
    const signInThroughDashboardMs = Math.round(performance.now() - dashboardStarted);
    await observer.goto(web + projectPath + '/board?task=' + authentication.id);
    await expect(observer.getByText(authentication.title, { exact: true }).first()).toBeVisible();
    const ownerEvents = frames(owner);
    await owner.goto(web + projectPath + '/board?task=' + authentication.id);
    await owner
      .getByLabel('Write a comment')
      .fill('Authentication is delayed by 8 hours while we wait for sign-off.');
    await owner.getByRole('button', { name: 'Post comment', exact: true }).click();
    await expect(
      observer.getByText('Authentication is delayed by 8 hours while we wait for sign-off.', {
        exact: true,
      }),
    ).toBeVisible({ timeout: 30_000 });
    console.log('PASS two authenticated browser sessions synchronized a persisted task comment');
    const insightWhere = { tenantId, projectId, key: 'impact:' + authentication.id };
    await expect
      .poll(() => db.workspaceInsight.findFirst({ where: insightWhere }), { timeout: 90_000 })
      .not.toBeNull();
    const insight = await db.workspaceInsight.findFirstOrThrow({ where: insightWhere });
    expect(insight.details.affected).toContain(communications.id);
    expect(insight.details.evidence).toMatchObject({ classification: 'INFERRED', kind: 'DELAY' });
    await expect
      .poll(() =>
        db.notification.count({
          where: { tenantId, userId: user.id, entityId: insight.id, type: 'PROJECT_RISK' },
        }),
      )
      .toBe(1);
    await expect
      .poll(() => ownerEvents.some((frame) => frame.includes('notification.created')), {
        timeout: 30_000,
      })
      .toBe(true);

    await owner.goto(web + projectPath + '/risks');
    const finding = owner
      .locator('article')
      .filter({ hasText: 'Review the source with the task owner' });
    await expect(finding).toBeVisible({ timeout: 20_000 });
    await finding.getByRole('button', { name: 'Review insight', exact: true }).click();
    await owner.getByLabel('Priority', { exact: true }).selectOption('URGENT');
    await owner.getByRole('button', { name: 'Request approval' }).click();
    await owner.getByRole('link', { name: 'Open approval request' }).click();
    const approvalPath = new URL(owner.url()).searchParams.get('approval');
    await expect(owner.getByRole('dialog', { name: 'Review approval' })).toContainText('URGENT');
    expect((await db.task.findUniqueOrThrow({ where: { id: authentication.id } })).priority).toBe(
      authentication.priority,
    );
    await owner.getByRole('button', { name: 'Confirm approve', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await db.agentApproval.findUniqueOrThrow({ where: { id: approvalPath } })).status,
      )
      .toBe('APPROVED');
    await owner.goto(web + '/agents?view=approvals&approval=' + approvalPath);
    await owner.getByRole('button', { name: 'Execute approved action' }).click();
    await expect
      .poll(
        async () =>
          (await db.task.findUniqueOrThrow({ where: { id: authentication.id } })).priority,
      )
      .toBe('URGENT');
    await expect
      .poll(
        () =>
          observerEvents.some(
            (frame) => frame.includes('task.updated') && frame.includes(authentication.id),
          ),
        { timeout: 30_000 },
      )
      .toBe(true);
    const priorityField = observer
      .getByRole('dialog', { name: authentication.title })
      .getByLabel('Priority', { exact: true });
    await expect(priorityField).toHaveValue('CRITICAL');
    await observer.reload();
    await expect(priorityField).toHaveValue('CRITICAL');
    expect(
      await db.auditLog.count({
        where: { tenantId, targetId: approvalPath, action: 'agent.approval_executed' },
      }),
    ).toBe(1);

    const outsider = await call('/auth/register', {
      body: {
        name: 'Independent workspace owner',
        email: 'phase28-outsider-' + run + '@example.test',
        password,
        tenantName: 'Independent ' + run,
      },
    });
    await call('/projects/' + projectId, { token: outsider.accessToken, status: 403 });
    await call('/agents/approvals/' + approvalPath, { token: outsider.accessToken, status: 404 });
    const report = {
      status: 'PASSED',
      provider: 'local deterministic',
      liveServices: [
        'PostgreSQL',
        'Redis',
        'Kafka',
        'API',
        'worker',
        'Socket.IO',
        'Vite',
        'Chromium',
      ],
      signInThroughDashboardMs,
      stages: [
        'onboarding',
        'plan',
        'DAG',
        'delay',
        'impact',
        'recommendation',
        'approval',
        'task update',
        'realtime',
        'notifications',
        'audit',
        'cross-tenant denial',
      ],
    };
    await writeFile('test-results/phase28-demo.json', JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  }
} catch (error) {
  for (const { service, logs } of processes) console.error(service, logs.join(''));
  throw error;
} finally {
  for (const { child } of processes) child.kill();
  await browser?.close();
  await vite?.close();
  await db.$disconnect();
}
