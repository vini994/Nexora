import console from 'node:console';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { clearTimeout, setTimeout } from 'node:timers';
import { expect } from '@playwright/test';

export function identityCode(child, email, type) {
  return new Promise((resolve, reject) => {
    const requestId = randomUUID();
    const timer = setTimeout(() => {
      complete();
      reject(new Error('Test mailbox timed out'));
    }, 6000);
    const receive = (message) => {
      if (message?.requestId !== requestId) return;
      complete();
      if (message.code) resolve(message.code);
      else reject(new Error('Local identity transport did not capture the message'));
    };
    const complete = () => {
      clearTimeout(timer);
      child.off('message', receive);
    };
    child.on('message', receive);
    child.send({ type, requestId, email });
  });
}

export async function verifyLiveOperations({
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
}) {
  const stages = [];
  const pass = async (stage) => {
    stages.push(stage);
    await writeFile(
      'test-results/phase281-browser-operations.json',
      JSON.stringify({ stages, provider: 'isolated local' }, null, 2) + '\n',
    );
    console.log('PASS ' + stage);
  };
  const email = 'phase281-' + run + '@example.test';
  const memberName = 'Release teammate ' + run;
  const privateName = 'Private workspace ' + run;
  const projectName = 'Kanban release ' + run;
  const taskTitle = 'Check cross-browser edits';

  await owner.goto(web + '/settings/members');
  await owner.locator('#invite-email').fill(email);
  await owner.getByRole('button', { name: 'Send invitation' }).click();
  await expect(owner.getByText('Invitation sent.', { exact: true })).toBeVisible();
  const code = await identityCode(child, email, 'invitation');
  const teammate = await browser.newPage();
  await teammate.goto(web + '/register');
  await teammate.getByLabel('Full name').fill(memberName);
  await credentials(teammate, true, email);
  await expect(teammate).toHaveURL(web + '/onboarding');
  await teammate.getByLabel('Workspace name').fill(privateName);
  await teammate.getByRole('button', { name: 'Create and open workspace' }).click();
  await expect(teammate).toHaveURL(web + '/');
  await teammate.goto(web + '/onboarding');
  await teammate.getByRole('button', { name: 'Use an invitation' }).click();
  await teammate.getByLabel('One-time code').fill(code);
  await teammate.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(teammate).toHaveURL(web + '/');
  const member = await db.user.findUniqueOrThrow({ where: { email } });
  await expect
    .poll(() =>
      db.membership.findFirst({
        where: { tenantId, userId: member.id, status: 'ACTIVE', role: 'MEMBER' },
      }),
    )
    .not.toBeNull();
  await pass(
    'Invitation transported by the API memory provider and accepted by a distinct browser user',
  );

  await owner.goto(web + '/projects');
  await owner.getByRole('button', { name: 'Create project', exact: true }).first().click();
  await owner.getByLabel('Project name').fill(projectName);
  await owner.getByRole('dialog').getByRole('button', { name: 'Create project' }).click();
  await expect(owner.getByRole('heading', { name: projectName })).toBeVisible();
  const project = await db.project.findFirstOrThrow({ where: { tenantId, name: projectName } });
  const path = '/projects/' + project.id + '/board';
  await owner.getByRole('button', { name: 'Settings & members' }).click();
  await owner.getByLabel('Add project member').selectOption(member.id);
  await owner.getByLabel('New member role').selectOption('EDITOR');
  await owner.getByRole('button', { name: 'Add member', exact: true }).click();
  await expect
    .poll(() =>
      db.projectMember.findFirst({
        where: { projectId: project.id, userId: member.id, role: 'EDITOR' },
      }),
    )
    .not.toBeNull();

  await teammate.goto(web + '/projects');
  await expect(teammate.getByText(projectName, { exact: true })).toBeVisible();
  async function switchTo(name) {
    await teammate.locator('.workspace-switch').click();
    await teammate
      .locator('.workspace-pop')
      .getByRole('button', { name: new RegExp(name) })
      .click();
    await expect(teammate.locator('.workspace-switch')).toContainText(name);
  }
  await switchTo(privateName);
  await teammate.goto(web + '/projects');
  await expect(teammate.getByText(projectName, { exact: true })).toHaveCount(0);
  await switchTo('Product launch ' + run);
  await teammate.goto(web + path);
  await expect(teammate.getByRole('heading', { name: projectName })).toBeVisible();
  await pass('Project role and tenant switching preserve the active workspace data boundary');

  await owner.goto(web + path);
  await owner.getByRole('button', { name: 'Add task', exact: true }).first().click();
  const modal = owner.getByRole('dialog');
  await modal.getByLabel('Task title').fill(taskTitle);
  await modal.getByLabel('Status', { exact: true }).selectOption('TO_DO');
  await modal.getByRole('button', { name: 'Add task' }).click();
  const card = owner.getByRole('button', { name: new RegExp(taskTitle) });
  await expect(card).toBeVisible();
  const task = await db.task.findFirstOrThrow({
    where: { tenantId, projectId: project.id, title: taskTitle },
  });
  await teammate.goto(web + path + '?task=' + task.id);
  await expect(teammate.getByRole('dialog', { name: taskTitle })).toBeVisible();
  const drop = owner
    .locator('.board-column')
    .filter({ has: owner.getByRole('heading', { name: /^In progress/ }) });
  const statusPath = api + '/v1/tasks/' + task.id + '/status';
  let releaseDrag;
  const resumeDrag = new Promise((resolve) => {
    releaseDrag = resolve;
  });
  const isStatusUpdate = (request) => request.url() === statusPath && request.method() === 'PATCH';
  await owner.route(statusPath, async (route) => {
    if (isStatusUpdate(route.request())) await resumeDrag;
    await route.continue();
  });
  try {
    await Promise.all([owner.waitForRequest(isStatusUpdate), card.dragTo(drop)]);
    const drawer = teammate.getByRole('dialog', { name: taskTitle });
    await drawer.getByLabel('Description').fill('Second user committed this edit first.');
    const updated = teammate.waitForResponse(
      (response) =>
        response.url() === api + '/v1/tasks/' + task.id && response.request().method() === 'PATCH',
    );
    await drawer.getByRole('button', { name: 'Save task' }).click();
    expect((await updated).status()).toBe(200);
    const conflicted = owner.waitForResponse((response) => isStatusUpdate(response.request()));
    releaseDrag();
    expect((await conflicted).status()).toBe(409);
    await expect(owner.getByText('Updated by someone else')).toBeVisible();
  } finally {
    releaseDrag();
  }
  await expect
    .poll(async () => (await db.task.findUniqueOrThrow({ where: { id: task.id } })).status)
    .toBe('TODO');
  await card.dragTo(drop);
  await expect
    .poll(async () => (await db.task.findUniqueOrThrow({ where: { id: task.id } })).status)
    .toBe('IN_PROGRESS');
  await expect(
    teammate.getByRole('dialog', { name: taskTitle }).getByLabel('Status', { exact: true }),
  ).toHaveValue('IN_PROGRESS');
  await owner.reload();
  await expect(drop.getByText(taskTitle, { exact: true })).toBeVisible();
  await pass(
    'Two real users exercised Kanban conflict rollback, retry, realtime update and reload',
  );

  await owner.goto(web + '/settings/notifications');
  await owner.getByLabel('Time zone (IANA name)').fill('Asia/Kolkata');
  await owner.getByRole('button', { name: 'Save preferences' }).click();
  await expect
    .poll(() =>
      db.notificationPreference.findFirst({
        where: { tenantId, userId: user.id, timeZone: 'Asia/Kolkata' },
      }),
    )
    .not.toBeNull();
  await owner.goto(web + '/settings/billing');
  await owner.getByRole('button', { name: 'Open test checkout' }).first().click();
  await expect(owner.getByText(/Local billing session created/)).toBeVisible();
  await expect(owner.getByText('Free plan', { exact: true })).toBeVisible();
  await teammate.goto(web + '/settings/billing');
  await expect(teammate.getByText(/have access/)).toBeVisible();
  await owner.goto(web + '/settings/integrations');
  await owner.getByRole('button', { name: 'Connect GitHub' }).click();
  await expect(owner.getByText(/OAuth provider credentials are not configured/i)).toBeVisible();
  await pass('Notification preferences, local billing restrictions and unconfigured OAuth error');

  await owner.goto(web + '/automations');
  const ruleName = 'Release action ' + run;
  await owner.getByRole('button', { name: 'Create rule', exact: true }).click();
  const createRule = owner.getByRole('dialog', { name: 'Create automation rule' });
  await createRule.getByLabel('Rule name').fill(ruleName);
  await createRule.getByRole('button', { name: 'Create rule' }).click();
  const rule = owner.getByRole('row').filter({ hasText: ruleName });
  await expect(rule).toBeVisible();
  const ruleState = async () =>
    (await db.automationRule.findFirst({ where: { tenantId, name: ruleName } }))?.enabled;
  expect(await ruleState()).toBe(true);
  await rule.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(ruleState).toBe(false);
  await rule.getByRole('button', { name: 'Enable', exact: true }).click();
  await expect.poll(ruleState).toBe(true);
  await rule.getByRole('button', { name: 'Delete', exact: true }).click();
  await owner.getByRole('dialog').getByRole('button', { name: 'Delete rule' }).click();
  await expect.poll(ruleState).toBeUndefined();
  await expect(rule).toHaveCount(0);
  await pass('Automation creation, pause, re-enable and deletion persisted through the browser');

  await owner.goto(web + '/settings/governance');
  await owner.getByLabel('Retention days (blank disables scheduled cleanup)').fill('60');
  await owner.getByRole('button', { name: 'Save retention policy' }).click();
  await expect
    .poll(
      async () =>
        (await db.tenant.findUniqueOrThrow({ where: { id: tenantId } }))
          .deletedDocumentRetentionDays,
    )
    .toBe(60);
  await owner.getByLabel('Collection', { exact: true }).selectOption('projects');
  await owner.getByRole('button', { name: 'Prepare export' }).click();
  const [download] = await Promise.all([
    owner.waitForEvent('download'),
    owner.getByRole('button', { name: 'Download JSON' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('nexora-projects-1.json');
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(exported.records.map(({ id }) => id)).toEqual([project.id]);
  await expect
    .poll(() => db.auditLog.count({ where: { tenantId, action: 'governance.workspace_exported' } }))
    .toBe(1);
  await teammate.goto(web + '/settings/governance');
  await expect(teammate.getByText(/have access/)).toBeVisible();
  await pass('Retention and browser export persisted with audit and a denied member route');

  await owner.goto(web + '/settings/ai-budget');
  await owner.getByLabel('Monthly token limit').fill('75000');
  await owner.getByLabel('Monthly cost limit (USD)').fill('25');
  await owner.getByRole('button', { name: 'Save budget' }).click();
  await expect
    .poll(
      async () => (await db.tenantAiBudget.findUnique({ where: { tenantId } }))?.monthlyTokenBudget,
    )
    .toBe(75000n);
  await owner.reload();
  await expect(owner.getByLabel('Monthly token limit')).toHaveValue('75000');
  await pass('AI budget persisted and was shown on reload');
}
