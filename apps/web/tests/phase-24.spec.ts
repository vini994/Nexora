import { expect, test, type Page } from '@playwright/test';
import type { Operations } from '@nexora/api-client';

const origin = 'http://127.0.0.1:5182';
const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const [projectId, tenantId, userId, taskId, otherId, edgeId] = [
  uuid(1),
  uuid(2),
  uuid(3),
  uuid(4),
  uuid(5),
  uuid(6),
] as const;
const time = '2026-12-10T10:00:00.000Z';
const content: Operations['PlanningController_edit']['input']['body']['content'] = {
  name: 'Launch plan',
  summary: 'Launch the product',
  requirements: [{ id: 'launch', description: 'Publish the launch page.', sources: ['brief'] }],
  ambiguities: [],
  assumptions: [],
  constraints: [],
  deliverables: ['Launch page'],
  acceptanceCriteria: ['Landing page is published'],
  milestones: [{ id: 'release', title: 'Release', criteria: ['Page is live'] }],
  tasks: [
    {
      id: 'publish',
      milestoneId: 'release',
      parentId: null,
      title: 'Publish page',
      description: 'Publish the reviewed page.',
      priority: 'HIGH',
      effortHours: 2,
      skill: null,
      requirements: ['launch'],
      rationale: 'Required for launch.',
      sources: ['brief'],
      acceptanceCriteria: ['Page is live'],
    },
  ],
  dependencies: [],
};

async function backend(page: Page) {
  const bearer =
    'test.' +
    Buffer.from(
      JSON.stringify({ sid: uuid(8), exp: Math.floor(Date.now() / 1000) + 900 }),
    ).toString('base64url') +
    '.signature';
  const tenant = { id: tenantId, name: 'Delivery Team', slug: 'delivery', status: 'ACTIVE' };
  let project = {
    id: projectId,
    tenantId,
    version: 1,
    name: 'Launch workspace',
    description: '',
    status: 'ACTIVE',
    slug: 'launch',
    ownerId: userId,
  };
  const task = {
    id: taskId,
    projectId,
    version: 1,
    title: 'Publish launch',
    status: 'TODO',
    description: '',
    priority: 'MEDIUM',
    assigneeId: null,
    dueDate: null,
    subtasks: [],
  };
  const other = { ...task, id: otherId, title: 'Write brief' };
  const milestones: { id: string; title: string; dueAt: string | null; status: string }[] = [];
  let hasEdge = true,
    conflict = true,
    approved = false,
    applied = false,
    version = 1;
  let planContent = content;
  const calls: string[] = [];
  await page.route('http://127.0.0.1:3000/v1/**', async (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    const method = request.method();
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'content-type, authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    };
    const reply = (json: unknown, status = 200) => route.fulfill({ headers, status, json });
    if (method === 'OPTIONS') return await route.fulfill({ headers, status: 204 });
    calls.push(method + ' ' + pathname);
    if (pathname === '/v1/auth/refresh')
      return await reply({
        tenantId,
        sessionId: uuid(8),
        sessionExpiresAt: time,
        accessToken: bearer,
      });
    expect(request.headers()['authorization']).toBe('Bearer ' + bearer);
    if (pathname === '/v1/users/me')
      return await reply({
        id: userId,
        name: 'Workspace Owner',
        email: 'test@example.test',
        status: 'ACTIVE',
        memberships: [{ id: uuid(7), role: 'OWNER', status: 'ACTIVE', tenant }],
      });
    if (pathname === '/v1/memberships' || pathname.endsWith('/members')) return await reply([]);
    const counts = { total: 2, done: 0, overdue: 0, blocked: 0, cancelled: 0 };
    const projects = {
      items: [
        { ...project, tasks: counts, health: { severity: 'LOW', score: 20, analyzedAt: time } },
      ],
      nextCursor: null,
    };
    const edge = {
      id: edgeId,
      sourceTaskId: otherId,
      targetTaskId: taskId,
      dependencyType: 'BLOCKS',
    };
    const graphNodes = [task, other].map((row) => ({ ...row, dueAt: row.dueDate }));
    if (pathname === '/v1/dashboards/tenant')
      return await reply({
        projects,
        taskCounts: counts,
        meetings: [],
        activity: [],
        overdue: [],
        highRisk: [],
        pendingApprovalCount: 0,
      });
    if (pathname === '/v1/dashboards/projects' || (pathname === '/v1/projects' && method === 'GET'))
      return await reply(projects);
    if (pathname === '/v1/projects' && method === 'POST') {
      const body = request.postDataJSON() as { name: string };
      project = { ...project, name: body.name };
      return await reply(project, 201);
    }
    if (pathname === '/v1/projects/' + projectId && method === 'PATCH') {
      const body = request.postDataJSON() as { version: number; name: string };
      expect(body.version).toBe(project.version);
      project = { ...project, version: project.version + 1, name: body.name };
      return await reply(project);
    }
    if (pathname === '/v1/projects/' + projectId) return await reply(project);
    if (
      pathname === '/v1/projects/' + projectId + '/archive' ||
      pathname === '/v1/projects/' + projectId + '/restore'
    ) {
      const body = request.postDataJSON() as { version: number };
      expect(body.version).toBe(project.version);
      project = {
        ...project,
        version: project.version + 1,
        status: pathname.endsWith('/archive') ? 'ARCHIVED' : 'ACTIVE',
      };
      return await reply(project);
    }
    if (pathname === '/v1/dashboards/projects/' + projectId)
      return await reply({
        completion: { ...counts, percent: 0 },
        milestones: { items: milestones, truncated: false },
        healthHistory: [],
      });
    if (pathname.endsWith('/graph')) {
      const kind = new URL(request.url()).searchParams.get('kind');
      return await reply({
        kind,
        items: kind === 'nodes' ? graphNodes : hasEdge ? [edge] : [],
        nextCursor: null,
      });
    }
    if (pathname === '/v1/tasks' && method === 'GET')
      return await reply({ items: [task, other], nextCursor: null });
    if (pathname === '/v1/tasks' && method === 'POST') {
      const body = request.postDataJSON() as { isMilestone?: boolean; title: string };
      expect(body.isMilestone).toBe(true);
      const row = { id: uuid(17), title: body.title, dueAt: null, status: 'BACKLOG' };
      milestones.push(row);
      return await reply({ ...task, ...row, isMilestone: true }, 201);
    }
    if (pathname === '/v1/tasks/' + taskId) return await reply(task);
    if (pathname.endsWith('/status')) {
      const body = request.postDataJSON() as { version: number; status: string };
      expect(body.version).toBe(task.version);
      if (conflict) {
        conflict = false;
        task.version++;
        return await reply({ error: { code: 'VERSION_CONFLICT', message: 'Stale version' } }, 409);
      }
      task.status = body.status;
      task.version++;
      return await reply(task);
    }
    if (pathname.endsWith('/impact') && pathname.startsWith('/v1/tasks/'))
      return await reply({ totalImpactedCount: 0, maxDepth: 0, topologicalOrder: [taskId] });
    if (pathname.includes('/intelligence/impact/'))
      return await reply({
        taskId,
        stale: false,
        impact: { criticalPath: [taskId], criticalHours: 2, confidence: 'HIGH', assumptions: [] },
      });
    if (pathname.endsWith('/dependencies') || pathname.endsWith('/dependents'))
      return await reply({ direct: hasEdge ? [edge] : [] });
    if (pathname.endsWith('/dependencies/' + edgeId) && method === 'DELETE') {
      hasEdge = false;
      return await reply({ id: edgeId, removed: true });
    }
    if (pathname === '/v1/project-plans' && method === 'POST')
      return await reply({ id: uuid(20), status: 'QUEUED', version }, 201);
    if (pathname === '/v1/project-plans/' + uuid(20) + '/compare') {
      expect(searchParams.get('from')).toBe('1');
      expect(searchParams.get('to')).toBe('2');
      return await reply({
        from: 1,
        to: 2,
        added: [],
        removed: [],
        changed: [],
        sections: ['name'],
      });
    }
    if (pathname === '/v1/project-plans/' + uuid(20) + '/regenerate') {
      expect(request.postDataJSON()).toEqual({ version });
      version++;
      approved = false;
      return await reply({ version, status: 'QUEUED' }, 201);
    }
    if (pathname.endsWith('/approve')) {
      const body = request.postDataJSON() as { version: number };
      expect(body.version).toBe(version);
      approved = true;
      return await reply({ version });
    }
    if (pathname.endsWith('/apply')) {
      expect(approved).toBe(true);
      applied = true;
      return await reply({ projectId });
    }
    if (pathname === '/v1/project-plans/' + uuid(20)) {
      if (method === 'PUT') {
        const body = request.postDataJSON() as {
          version: number;
          content: Operations['PlanningController_edit']['input']['body']['content'];
        };
        expect(body.version).toBe(version);
        version++;
        planContent = body.content;
        approved = false;
        return await reply({ version });
      }
      return await reply({
        currentVersion: version,
        version,
        status: 'READY',
        appliedVersion: applied ? version : null,
        approval: approved ? { stale: false, expiresAt: '2099-01-01T00:00:00Z' } : null,
        content: planContent,
        preview: {
          project: { name: planContent.name },
          tasks: [],
          milestones: [],
          dependencies: [],
        },
        result: applied ? { projectId } : null,
      });
    }
    return await reply({ items: [], nextCursor: null });
  });
  return calls;
}

test('project creation, milestone persistence, Kanban rollback and dependency removal', async ({
  page,
}) => {
  const calls = await backend(page);
  await page.goto(origin + '/projects');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByLabel('Project name').fill('Release workspace');
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { name: 'Release workspace' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings & members' }).click();
  await page.getByLabel('Project name').fill('Reviewed workspace');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Reviewed workspace' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings & members' }).click();
  await page.getByRole('button', { name: 'Archive project' }).click();
  await expect(page.getByRole('heading', { name: 'Project archived' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings & members' }).click();
  await page.getByRole('button', { name: 'Restore project' }).click();
  await page.getByRole('button', { name: 'Create milestone' }).click();
  await page.getByLabel('Task title').fill('Release candidate');
  await page.getByRole('dialog').getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByRole('button', { name: /^Release candidate/ })).toBeVisible();
  const todo = page
    .locator('.board-column')
    .filter({ has: page.getByRole('heading', { name: /^To do/ }) });
  const progress = page
    .locator('.board-column')
    .filter({ has: page.getByRole('heading', { name: /^In progress/ }) });
  const drag = () => page.getByRole('button', { name: /Publish launch/ }).dragTo(progress);
  await drag();
  await expect(page.getByText('Updated by someone else')).toBeVisible();
  await expect(todo.getByText('Publish launch')).toBeVisible();
  await drag();
  await expect(progress.getByText('Publish launch')).toBeVisible();
  await page.reload();
  await expect(progress.getByText('Publish launch')).toBeVisible();
  await page.getByRole('link', { name: 'Dependencies' }).click();
  await page.getByRole('button', { name: /Publish launch/ }).click();
  await expect(page.getByText('2 hours')).toBeVisible();
  await page.getByRole('button', { name: 'Remove dependency' }).click();
  await expect(page.getByRole('button', { name: 'Remove dependency' })).toHaveCount(0);
  expect(calls).toContain('DELETE /v1/tasks/' + otherId + '/dependencies/' + edgeId);
});

test('brief review, versioned edit, explicit approval and apply', async ({ page }) => {
  await backend(page);
  await page.goto(origin + '/project-plans');
  await page.getByLabel('Product brief').fill('Prepare a customer launch plan.');
  await page.getByRole('button', { name: 'Generate plan' }).click();
  await expect(page.getByRole('heading', { name: 'Proposed changes' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply approved plan' })).toBeDisabled();
  await page
    .getByLabel('Structured plan content')
    .fill(JSON.stringify({ ...content, name: 'Reviewed launch' }));
  await page.getByRole('button', { name: 'Save new version' }).click();
  await expect(page.getByText('Version 2: READY')).toBeVisible();
  await page.getByRole('button', { name: 'Compare versions' }).click();
  await expect(page.getByText('Changed sections: name')).toBeVisible();
  await page.getByRole('button', { name: 'Approve version 2' }).click();
  await expect(page.getByRole('button', { name: 'Apply approved plan' })).toBeEnabled();
  await page.getByRole('button', { name: 'Regenerate plan' }).click();
  await expect(page.getByText('Version 3: READY')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply approved plan' })).toBeDisabled();
  await page.getByRole('button', { name: 'Approve version 3' }).click();
  await page.getByRole('button', { name: 'Apply approved plan' }).click();
  await expect(page.getByRole('link', { name: 'Open created project' })).toBeVisible();
});
