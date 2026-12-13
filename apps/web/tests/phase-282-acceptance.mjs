import console from 'node:console';
import { randomBytes } from 'node:crypto';
import { expect } from '@playwright/test';
import { identityCode } from './phase-281-operations.mjs';

export async function verifyLocalAcceptance({
  owner,
  browser,
  db,
  web,
  user,
  email,
  credentials,
  child,
}) {
  await owner.goto(web + '/verify-email');
  await owner.getByRole('button', { name: 'Send verification code' }).click();
  await expect(owner.getByRole('status')).toContainText('Check your email');
  await owner.getByLabel('One-time code').fill(await identityCode(child, email, 'verification'));
  await owner.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(owner.getByText('Your email is verified.')).toBeVisible();
  expect(
    (await db.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerifiedAt,
  ).toBeTruthy();
  await owner.reload();
  await expect(owner.getByText('Your email is verified.')).toBeVisible();
  console.log('PASS delivered verification code, database verification and reload');

  await owner.goto(web + '/settings/integrations');
  await owner.getByRole('button', { name: 'Connect Google Calendar' }).click();
  await expect(owner.getByText(/OAuth provider credentials are not configured/i)).toBeVisible();
  console.log('PASS Google Calendar missing credentials shown by the live frontend');

  const recovery = await browser.newPage();
  await recovery.goto(web + '/password-recovery');
  await recovery.getByLabel('Email address').fill(email);
  await recovery.getByRole('button', { name: 'Send recovery code' }).click();
  await expect(recovery.getByRole('status')).toContainText('If an account exists');
  const code = await identityCode(child, email, 'recovery');
  const nextPassword = randomBytes(24).toString('base64url') + 'aA1!';
  await recovery.getByRole('button', { name: 'Enter a recovery code' }).click();
  async function submitCode() {
    await recovery.getByLabel('One-time code').fill(code);
    await recovery.getByLabel('New password').fill(nextPassword);
    await recovery.getByRole('button', { name: 'Reset password', exact: true }).click();
  }
  await submitCode();
  await expect(recovery.getByText(/Password updated/)).toBeVisible();
  await owner.goto(web + '/projects');
  await expect(owner.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await submitCode();
  await expect(recovery.getByText(/invalid|expired/i).first()).toBeVisible();
  await recovery.getByRole('link', { name: 'Back to sign in' }).click();
  await credentials(recovery);
  await expect(recovery.getByText(/invalid credentials/i)).toBeVisible();
  await recovery.getByLabel('Password', { exact: true }).fill(nextPassword);
  await recovery.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(recovery).toHaveURL(web + '/');
  console.log(
    'PASS recovery delivery, session revocation, code replay denial and new-password login',
  );
}
