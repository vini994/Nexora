import { mkdir, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { fixedTime, screens } from './routes';

const reference = process.env.NEXORA_REFERENCE_URL;
test.describe.configure({ mode: 'parallel' });

async function capture(page: Page) {
  await page.bringToFront();
  await expect(page.locator('.skeleton')).toHaveCount(0);
  const bell = page.locator('.bell');
  if (await bell.count()) {
    await expect(bell).toHaveAttribute('aria-label', 'Notifications, 2 unread');
    await expect(page.locator('.nav-link[href="/agents"] .badge')).toHaveText('2');
  }
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  return await page.screenshot({
    animations: 'disabled',
    caret: 'hide',
    fullPage: true,
    timeout: 20_000,
  });
}

async function differentPixels(page: Page, first: Buffer, second: Buffer) {
  if (first.equals(second)) return { pixels: 0, maxChannelDelta: 0 };
  return await page.evaluate(
    async (png) => {
      async function decode(base64: string) {
        const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas 2D unavailable');
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        return {
          width: canvas.width,
          height: canvas.height,
          data: context.getImageData(0, 0, canvas.width, canvas.height).data,
        };
      }
      const [a, b] = await Promise.all([decode(png[0]), decode(png[1])]);
      if (a.width !== b.width || a.height !== b.height) return null;
      let pixels = 0;
      let maxChannelDelta = 0;
      for (let i = 0; i < a.data.length; i += 4) {
        let delta = 0;
        for (let channel = 0; channel < 4; channel++) {
          delta = Math.max(
            delta,
            Math.abs((a.data[i + channel] ?? 0) - (b.data[i + channel] ?? 0)),
          );
        }
        if (delta) pixels++;
        maxChannelDelta = Math.max(maxChannelDelta, delta);
      }
      return { pixels, maxChannelDelta };
    },
    [first.toString('base64'), second.toString('base64')] as const,
  );
}

const overlays: { path: string; button: string; role: 'button' | 'tab'; name: string }[] = [
  { path: '/', button: 'Search anything...', role: 'button', name: 'search' },
  { path: '/', button: 'AI Copilot', role: 'button', name: 'copilot' },
  { path: '/projects', button: 'Create project', role: 'button', name: 'create-project' },
  {
    path: '/projects/atlas',
    button: 'Settings & members',
    role: 'button',
    name: 'project-settings',
  },
  { path: '/meetings', button: 'Add meeting', role: 'button', name: 'add-meeting' },
  { path: '/automations', button: 'Digest preview', role: 'button', name: 'digest-preview' },
];

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 390, height: 844 },
]) {
  test(`Figma screenshot parity at ${viewport.width} × ${viewport.height}`, async ({
    browser,
    baseURL,
  }, info) => {
    test.skip(!reference, 'Set NEXORA_REFERENCE_URL to an isolated Figma preview.');
    if (!reference || !baseURL) throw new Error('Comparison origins are required');
    test.setTimeout(180_000);
    const context = await browser.newContext({
      viewport,
      timezoneId: 'Asia/Kolkata',
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    const actual = await context.newPage();
    const original = await context.newPage();
    await Promise.all([
      actual.clock.setFixedTime(fixedTime),
      original.clock.setFixedTime(fixedTime),
    ]);
    const out = info.outputPath('screenshots');
    await mkdir(out, { recursive: true });
    let checked = 0;
    async function compare(path: string, name: string, ready: (page: Page) => Promise<void>) {
      await Promise.all([actual.goto(baseURL + path), original.goto(reference + path)]);
      await Promise.all([ready(actual), ready(original)]);
      // Capture both pages in the foreground so their compositing conditions match.
      const a = await capture(actual);
      const b = await capture(original);
      const slug = String(++checked).padStart(2, '0') + '-' + name;
      await Promise.all([
        writeFile(`${out}/${slug}-web.png`, a),
        writeFile(`${out}/${slug}-reference.png`, b),
      ]);
      const delta = await differentPixels(actual, a, b);
      // Edge may round antialiased pixels differently between identical renders.
      if (delta?.pixels)
        console.log(String(viewport.width) + 'px ' + name + ' ' + JSON.stringify(delta));
      expect.soft(delta, path + ' ' + name + ' dimensions').not.toBeNull();
      if (delta) {
        expect.soft(delta.pixels, path + ' ' + name + ' changed pixels').toBeLessThanOrEqual(4);
        expect
          .soft(delta.maxChannelDelta, path + ' ' + name + ' color delta')
          .toBeLessThanOrEqual(2);
      }
    }
    try {
      for (const [path, name] of screens) {
        await compare(
          path,
          path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'dashboard',
          async (page) => {
            await expect(
              page.getByRole('heading', { name, exact: typeof name === 'string' }).first(),
            ).toBeVisible();
          },
        );
      }
      await compare('/projects/atlas/board?task=NX-104', 'task-drawer', async (page) => {
        await expect(
          page.getByRole('dialog').getByText('Waiting on the final schema from platform.'),
        ).toBeVisible();
      });
      for (const { path, button, role, name } of overlays) {
        await compare(path, name, async (page) => {
          if (name === 'search') {
            await page.locator('.search-trigger').click();
          } else await page.getByRole(role, { name: button, exact: true }).click();
          await expect(page.getByRole('dialog')).toBeVisible();
        });
      }
      console.log(`Compared ${checked} screenshot pairs at ${viewport.width} × ${viewport.height}`);
    } finally {
      await context.close();
    }
  });
}
