/** Two real accounts in separate browser contexts, and the share-and-accept hand-over between them. */
import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test';
import { openShareDialog } from './invite-helper';
import { signUpAndSignIn, uniqueAuthedEmail, waitForAuthedShell } from './rowboat-auth';

const PASSWORD = 'Checklist-Folders-Test-2026!';

export interface Person {
  ctx: BrowserContext;
  page: Page;
  email: string;
  password: string;
}

export async function newPerson(browser: Browser, label: string): Promise<Person> {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[pageerror ${label}]`, e.message));
  const email = uniqueAuthedEmail(label);
  await signUpAndSignIn(page, { email, password: PASSWORD, name: label });
  return { ctx, page, email, password: PASSWORD };
}

/** Shares `folder` with `email` and returns the path of the invite link. */
export async function shareFolder(
  owner: Page,
  folder: string,
  email: string,
  role: 'reader' | 'writer',
): Promise<string> {
  await openShareDialog(owner, folder);
  const dialog = owner.getByRole('dialog');
  await dialog.getByPlaceholder('colleague@example.com').fill(email);
  await owner.getByLabel('Permission').selectOption(role);
  await owner.getByRole('button', { name: 'Copy link' }).click();
  const link = owner.locator('input[value*="/invite/"]');
  await expect(link).toBeVisible({ timeout: 30_000 });
  // The agent holds admin on the group but must never surface as a collaborator.
  await expect(dialog.getByText(/agent:/i)).toHaveCount(0);
  const path = new URL(await link.inputValue()).pathname;
  await owner.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  return path;
}

export async function acceptInvite(page: Page, invitePath: string): Promise<void> {
  await page.goto(invitePath);
  await page.getByRole('button', { name: 'Accept Invite' }).click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 });
  await waitForAuthedShell(page);
}
