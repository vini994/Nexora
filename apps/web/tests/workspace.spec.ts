import { expect, test } from '@playwright/test';
import { fixedTime, screens } from './routes';

test('every route and nested view loads from a direct URL', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.setFixedTime(fixedTime);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const [path, name] of screens) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect(
        page.getByRole('heading', { name, exact: typeof name === 'string' }).first(),
      ).toBeVisible();
    });
  }
  expect(errors).toEqual([]);
});

test('demo task drawer, keyboard search and tenant switching use scoped data', async ({ page }) => {
  await page.goto('/projects/atlas/board?task=NX-104');
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('Waiting on the final schema from platform.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Search workspace' });
  const input = search.getByRole('textbox');
  const unrelated = search.getByRole('button', { name: /Website Refresh/ });
  await expect(unrelated).toBeVisible();
  await input.fill('Atlas');
  await expect(unrelated).toHaveCount(0);
  await expect(search.getByRole('button', { name: /Project Atlas/ })).toBeVisible();
  await input.press('Enter');
  await expect(page).toHaveURL(/\/projects\/atlas$/);
  await page.getByRole('button', { name: /Studio North/ }).click();
  await page.getByRole('button', { name: /North Labs/ }).click();
  await expect(page.getByText('North Labs', { exact: true })).toBeVisible();
  await expect(page.getByText('Project Atlas', { exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/projects\/atlas\/board/);
  await expect(page.getByText('You don’t have access')).toBeVisible();
});

test('mobile navigation, upload picker and approval confirmation are reachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle navigation' }).click();
  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible();
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload document', exact: true }).click();
  await picker;
  await page.goto('/agents?view=approvals');
  const action = page.locator('article').filter({ hasText: 'notification.send' });
  await action.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('dialog', { name: 'Confirm approve' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
