import { spawn } from 'node:child_process';
import console from 'node:console';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { PrismaClient } from '@prisma/client';

const api = 'http://127.0.0.1:33134',
  rt = 'http://127.0.0.1:33135',
  app = 'http://127.0.0.1:5187';
if (!process.env.DATABASE_URL?.includes('/nexora_release_phase25_'))
  throw Error('Use a dedicated Phase 25 database.');
const useObjectStorage = process.env.STORAGE_DRIVER === 's3';
if (useObjectStorage && new URL(process.env.S3_ENDPOINT).hostname !== '127.0.0.1')
  throw Error('Use dedicated local test object storage.');
const env = {
  ...process.env,
  NODE_ENV: 'development',
  API_PORT: '33134',
  REALTIME_PORT: '33135',
  CORS_ORIGIN: app,
  STORAGE_DRIVER: useObjectStorage ? 's3' : 'memory',
  OTEL_ENABLED: 'false',
  LLM_PROVIDER: 'local',
};
const services = ['api', 'realtime', 'worker'].map((service) => {
  const child = spawn(process.execPath, ['apps/' + service + '/dist/main.js'], {
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const errors = [];
  child.stdout.resume();
  child.stderr.on('data', (data) => {
    errors.push(String(data));
    if (errors.length > 5) errors.shift();
  });
  return { service, child, errors };
});
const prisma = new PrismaClient();
let vite, browser;
async function waitFor(url) {
  for (let i = 0; i < 150; i++) {
    if (services.some(({ child }) => child.exitCode !== null))
      throw Error(
        services
          .map(
            ({ service, child, errors }) => service + ': ' + child.exitCode + ' ' + errors.join(''),
          )
          .join('\n'),
      );
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {
      // The child may still be starting.
    }
    await sleep(300);
  }
  throw Error('Service readiness timed out: ' + url);
}
async function call(path, { token, body, method = body ? 'POST' : 'GET', expected } = {}) {
  const res = await fetch(api + '/v1' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: app,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body && JSON.stringify(body),
  });
  if (expected) {
    if (res.status !== expected) throw Error(path + ' got ' + res.status);
    return;
  }
  if (!res.ok) throw Error(path + ' got ' + res.status);
  return res.json();
}
async function signIn(page, email, password) {
  await page.goto(app + '/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(app + '/');
}
function sampleWav() {
  const data = Buffer.alloc(44 + 16_000);
  data.write('RIFF', 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24);
  data.writeUInt32LE(16_000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(16_000, 40);
  return data;
}
try {
  await waitFor(api + '/health/ready');
  await waitFor(rt + '/socket.io/?EIO=4&transport=polling');
  process.env.VITE_NEXORA_API_ORIGIN = api;
  process.env.VITE_NEXORA_REALTIME_ORIGIN = rt;
  vite = await createServer({
    root: resolve('apps/web'),
    server: { host: '127.0.0.1', port: 5187, strictPort: true },
  });
  await vite.listen();
  const suffix = randomUUID().slice(0, 8);
  const firstEmail = 'phase25-owner-' + suffix + '@example.test',
    secondEmail = 'phase25-member-' + suffix + '@example.test';
  const team = 'Phase 25 ' + suffix,
    secondary = 'Other ' + suffix;
  const password = 'Phase25-' + randomUUID();
  const owner = await call('/auth/register', {
    body: { email: firstEmail, password, name: 'Knowledge owner', tenantName: team },
  });
  const mate = await call('/auth/register', {
    body: { email: secondEmail, password, name: 'Knowledge teammate', tenantName: secondary },
  });
  const project = await call('/projects', {
    token: owner.accessToken,
    body: { name: 'Delivery ' + suffix },
  });
  await prisma.membership.create({
    data: {
      tenantId: owner.activeTenant.id,
      userId: mate.user.id,
      role: 'MEMBER',
      status: 'ACTIVE',
    },
  });
  await prisma.projectMember.create({
    data: { projectId: project.id, userId: mate.user.id, role: 'COMMENTER' },
  });
  const meeting = await call('/meetings', {
    token: owner.accessToken,
    body: { title: 'Release coordination ' + suffix, projectId: project.id },
  });
  await call('/meetings/' + meeting.id, { token: mate.accessToken, expected: 404 });
  browser = await chromium.launch({ channel: 'msedge' });
  const first = await browser.newPage(),
    second = await browser.newPage();
  const frames = [];
  second.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && payload.includes('workspace.event')) frames.push(payload);
    }),
  );
  await Promise.all([signIn(first, firstEmail, password), signIn(second, secondEmail, password)]);
  await second.getByRole('button', { name: new RegExp(secondary + ' Workspace') }).click();
  await second.getByRole('button', { name: new RegExp(team + ' member', 'i') }).click();
  await expect(second.getByRole('button', { name: new RegExp(team + ' Workspace') })).toBeVisible();
  if (useObjectStorage) {
    const uploadRequests = [];
    const storageOrigin = new URL(process.env.S3_ENDPOINT).origin;
    first.on('response', (response) => {
      const url = new URL(response.url());
      if (
        url.origin === storageOrigin ||
        (url.origin === api && url.pathname.includes('/documents'))
      )
        uploadRequests.push(
          `${url.origin === storageOrigin ? 'storage' : 'api'} ${response.request().method()} ${response.status()}`,
        );
    });
    first.on('requestfailed', (request) => {
      if (new URL(request.url()).origin === storageOrigin)
        uploadRequests.push(`storage ${request.method()} ${request.failure()?.errorText}`);
    });
    await first.goto(app + '/documents');
    await first.getByLabel('Upload to project').selectOption(project.id);
    const body = 'Phase 25 searchable release documentation ' + suffix;
    const filename = 'release-' + suffix + '.txt';
    await first.locator('input[type=file]').setInputFiles({
      name: filename,
      mimeType: 'text/plain',
      buffer: Buffer.from(body),
    });
    try {
      await first.getByRole('link', { name: filename }).click({ timeout: 40_000 });
    } catch (error) {
      console.error('Upload request status:', uploadRequests.join(', '));
      throw error;
    }
    await expect(first.getByRole('button', { name: 'Download' })).toBeVisible({ timeout: 75_000 });
    await first.getByRole('button', { name: 'Extracted chunks', exact: false }).click();
    await expect(first.getByText(body)).toBeVisible();
    const id = new URL(first.url()).pathname.split('/').at(-1);
    const download = await call('/documents/' + id + '/download-url', { token: owner.accessToken });
    if ((await (await fetch(download.downloadUrl)).text()) !== body)
      throw Error('Downloaded bytes differ.');
    await call('/documents/' + id + '/download-url', { token: mate.accessToken, expected: 403 });
    console.log(
      'PASS signed browser document PUT, confirm, Kafka extraction, authorized download and tenant isolation.',
    );
  }
  await Promise.all([
    first.goto(app + '/meetings/' + meeting.id),
    second.goto(app + '/meetings/' + meeting.id),
  ]);
  await expect(second.getByRole('heading', { name: meeting.title })).toBeVisible();
  await first.getByRole('button', { name: 'Attach recording' }).click();
  if (useObjectStorage)
    await first.getByLabel('Recording file').setInputFiles({
      name: 'sample.wav',
      mimeType: 'audio/wav',
      buffer: sampleWav(),
    });
  else await first.getByLabel('Recording URL').fill('https://media.example.test/launch.wav');
  await first.getByRole('button', { name: 'Queue processing' }).click();
  await expect(first.getByRole('heading', { name: 'Summary' })).toBeVisible({ timeout: 75_000 });
  await expect(first.getByRole('button', { name: '0:05', exact: true })).toBeVisible();
  if (useObjectStorage) {
    const audio = await first.locator('audio').getAttribute('src');
    const object = await fetch(audio);
    if (!object.ok || !Buffer.from(await object.arrayBuffer()).equals(sampleWav()))
      throw Error('Recording playback bytes differ.');
    console.log(
      'PASS signed browser recording PUT, confirm, audio scanning and authorized playback.',
    );
  }
  await first.getByRole('button', { name: 'Convert to task' }).first().click();
  await expect(first.getByRole('link', { name: 'Open converted task' })).toBeVisible();
  await first.getByLabel('Write a comment').fill('Release approved for review');
  await first.getByRole('button', { name: 'Post comment' }).click();
  await expect(second.getByText('Release approved for review')).toBeVisible({ timeout: 8000 });
  await expect.poll(() => frames.some((f) => f.includes('comment.created'))).toBeTruthy();
  await second.getByRole('button', { name: 'Reply', exact: true }).click();
  await second.getByLabel('Write a comment').fill('I will verify rollout');
  await second.getByRole('button', { name: 'Post reply' }).click();
  await expect(first.getByText('I will verify rollout')).toBeVisible({ timeout: 8000 });
  await first.getByRole('button', { name: 'like reaction' }).last().click();
  await expect(second.getByRole('button', { name: 'like reaction' }).last()).toContainText('1', {
    timeout: 8000,
  });
  await expect.poll(() => frames.some((f) => f.includes('comment.reaction_changed'))).toBeTruthy();
  await first.getByRole('button', { name: /search anything/i }).click();
  await first.getByRole('button', { name: 'Meeting', exact: true }).click();
  await first.getByLabel('Search query').fill(meeting.title);
  await expect(first.getByRole('button', { name: new RegExp(meeting.title) })).toBeVisible({
    timeout: 12000,
  });
  console.log(
    'PASS live Kafka meeting pipeline, summary and task conversion, cross-tenant rejection, hybrid search, two authenticated users with Socket.IO comments, replies and reactions.',
  );
} finally {
  await browser?.close();
  await vite?.close();
  await prisma.$disconnect();
  for (const { child } of services) child.kill();
}
