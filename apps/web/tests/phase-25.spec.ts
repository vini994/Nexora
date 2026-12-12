import { expect, test, type Page } from '@playwright/test';

const web = 'http://127.0.0.1:5182';
const server = 'http://127.0.0.1:3000';
const storage = 'http://127.0.0.1:39025';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tenantId = id(1),
  userId = id(2),
  projectId = id(3),
  documentId = id(4);
const at = '2026-12-10T10:00:00.000Z';

async function knowledgeFixture(page: Page) {
  const accessToken = `test.${Buffer.from(JSON.stringify({ sid: id(5), exp: Math.floor(Date.now() / 1000) + 900 })).toString('base64url')}.signature`;
  const tenant = { id: tenantId, name: 'Knowledge Team', slug: 'knowledge', status: 'ACTIVE' };
  const profile = {
    id: userId,
    name: 'Knowledge Tester',
    email: 'knowledge@example.test',
    status: 'ACTIVE',
    memberships: [{ id: id(6), role: 'OWNER', status: 'ACTIVE', tenant }],
  };
  const claims = {
    accessToken,
    tenantId,
    activeTenant: tenant,
    sessionId: id(5),
    sessionExpiresAt: at,
  };
  const headers = {
    'Access-Control-Allow-Origin': web,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS, PUT',
  };
  const calls: string[] = [];
  let signedIn = false;
  let uploaded = false;
  let confirmed = false;
  let reads = 0;
  const doc = () => ({
    id: documentId,
    name: 'launch.txt',
    projectId,
    sizeBytes: 21,
    mimeType: 'text/plain',
    createdAt: at,
    status: confirmed ? (++reads === 1 ? 'UPLOADED' : 'PROCESSED') : 'UPLOADING',
  });
  await page.route(storage + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: { ...headers, 'Access-Control-Allow-Headers': 'content-type, if-none-match' },
      });
    }
    expect(req.method()).toBe('PUT');
    expect(req.headers().authorization).toBeUndefined();
    expect(req.headers()['if-none-match']).toBe('*');
    expect(req.postData()).toBe('Nexora launch notes.');
    uploaded = true;
    return route.fulfill({ status: 200, headers });
  });
  await page.route(server + '/v1/**', async (route) => {
    const req = route.request();
    const { pathname: path, searchParams: query } = new URL(req.url());
    const method = req.method();
    if (method === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          ...headers,
          'Access-Control-Allow-Headers': 'authorization, content-type, x-tenant-id',
        },
      });
    calls.push(`${method} ${path}`);
    const reply = (json: unknown, status = 200) => route.fulfill({ headers, json, status });
    if (path === '/v1/auth/refresh')
      return signedIn ? reply(claims) : reply({ error: { code: 'INVALID_SESSION' } }, 401);
    if (path === '/v1/auth/login') {
      signedIn = true;
      return reply({ ...claims, user: profile });
    }
    if (path === '/v1/users/me') return reply(profile);
    if (path === '/v1/projects')
      return reply({
        items: [{ id: projectId, name: 'Launch project', status: 'ACTIVE' }],
        nextCursor: null,
      });
    if (path === '/v1/documents')
      return reply({ items: confirmed ? [doc()] : [], nextCursor: null });
    if (path === '/v1/documents/upload-url')
      return reply(
        {
          documentId,
          uploadUrl: storage + '/upload',
          requiredHeaders: { 'If-None-Match': '*', 'Content-Type': 'text/plain' },
          expiresInSeconds: 900,
        },
        201,
      );
    if (path === `/v1/documents/${documentId}/confirm`) {
      expect(uploaded).toBe(true);
      confirmed = true;
      return reply(doc());
    }
    if (path === `/v1/documents/${documentId}`) return reply(doc());
    if (path === `/v1/documents/${documentId}/chunks`)
      return reply([{ id: id(7), chunkIndex: 0, content: 'Nexora launch notes.' }]);
    if (path === '/v1/search') {
      expect(query.get('mode')).toBe('hybrid');
      const more = query.get('offset') === '12';
      return reply({
        items: more
          ? [
              {
                id: documentId,
                entityType: 'DOCUMENT',
                title: 'launch.txt',
                snippet: 'Release sequencing.',
              },
            ]
          : [
              {
                id: id(8),
                entityType: 'DOCUMENT',
                title: 'roadmap.txt',
                snippet: 'Roadmap notes.',
              },
            ],
        nextCursor: more ? null : '12',
      });
    }
    return reply({ items: [], nextCursor: null });
  });
  await page.goto(web + '/documents');
  await page.getByLabel('Email address').fill(profile.email);
  await page.getByLabel('Password', { exact: true }).fill('local-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  return calls;
}

test('uploads directly to storage, confirms transfer and opens extracted text', async ({
  page,
}) => {
  const calls = await knowledgeFixture(page);
  await page.getByLabel('Upload to project').selectOption(projectId);
  await page.locator('input[type=file]').setInputFiles({
    name: 'launch.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Nexora launch notes.'),
  });
  await page.getByRole('link', { name: 'launch.txt' }).click();
  await expect(page.getByRole('button', { name: 'Download' })).toBeVisible();
  expect(calls).not.toContain(`GET /v1/documents/${documentId}/chunks`);
  await page.getByRole('button', { name: /extracted chunks/i }).click();
  await expect(page.getByText('Nexora launch notes.')).toBeVisible();
});

test('debounces hybrid queries, pages results and navigates to a source', async ({ page }) => {
  const calls = await knowledgeFixture(page);
  await page.getByRole('button', { name: /search anything/i }).click();
  const query = page.getByLabel('Search query');
  await page.getByRole('button', { name: 'Document', exact: true }).click();
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 100));
  await query.fill('la');
  await query.fill('launch');
  await page.clock.runFor(300);
  await page.clock.resume();
  await expect(page.getByText('Roadmap notes.')).toBeVisible();
  expect(calls.filter((call) => call.endsWith('/v1/search'))).toHaveLength(1);
  await page.getByRole('button', { name: 'Load more results' }).click();
  await expect(page.getByText('Release sequencing.')).toBeVisible();
  await page.getByRole('button', { name: /launch.txt/ }).click();
  await expect(page).toHaveURL(web + '/documents/' + documentId);
});
