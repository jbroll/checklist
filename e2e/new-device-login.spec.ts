/**
 * New-device login e2e — duplicate default-seed regression test.
 *
 * Reproduces the "second Quick Errands on every new-device login" report: device 1 signs
 * up (genuinely-new user gets exactly one seeded "Quick Errands" list); device 2 is a
 * fresh browser context (no storage — a new device), starts anonymous, then signs into
 * the SAME account. Expected: device 2 never seeds while anonymous, and after login the
 * account shows exactly one "Quick Errands" — the claim plus the post-login server pull
 * must not mint a second copy.
 *
 * Uses real email/password auth (CHECKLIST_TEST_AUTH=1, see e2e/helpers/rowboat-auth.ts):
 * signup on device 1, signin (same credentials) on device 2.
 */
import { expect, type Page, test } from '@playwright/test';
import { uniqueFolderName } from './helpers/folder-name';
import { waitForFolderPush } from './helpers/invite-helper';
import { signInWithEmail, signUpAndSignIn, uniqueAuthedEmail } from './helpers/rowboat-auth';
import {
  addItem,
  clickRow,
  createFolderIn,
  createListIn,
  expectNested,
  folderRow,
  notices,
  pushBody,
} from './helpers/tree';

test('second-device login keeps exactly one seeded Quick Errands list', async ({
  page,
  browser,
}) => {
  // Two sign-ins plus the settle wait run close to the default 30s under a full parallel suite.
  test.slow();
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type()))
      console.log('[console]', m.type(), m.text().slice(0, 500));
  });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 500)));
  const email = uniqueAuthedEmail('new-device-login');
  const password = 'Checklist-New-Device-2026!';

  // Device 1: fresh signup. Genuinely-new user → exactly one seeded list.
  await signUpAndSignIn(page, { email, password, name: 'Device One' });
  await expect(page.getByText('Quick Errands')).toHaveCount(1, { timeout: 30000 });

  // Device 2: a brand-new browser context (no storage) = a new device.
  const device2 = await browser.newContext();
  const page2 = await device2.newPage();
  try {
    await page2.goto('/');
    await page2.waitForLoadState('networkidle');
    // Anonymous on a new device: no seeded content (anon stores are never seeded).
    await expect(page2.getByText('Quick Errands')).toHaveCount(0, { timeout: 15000 });

    // Sign into the SAME account from device 2: anon-claim + server pull must converge
    // on the one existing list, not mint a second.
    await signInWithEmail(page2, { email, password });
    await expect(page2.getByText('Quick Errands')).toHaveCount(1, { timeout: 30000 });

    // Settle: the post-login pull and any deferred seeding have landed by now; a
    // second copy arriving late still fails the test.
    await page2.waitForTimeout(5000);
    expect(await page2.getByText('Quick Errands').count()).toBe(1);
    await expect(notices(page2)).toHaveText('');
  } finally {
    await device2.close();
  }

  // Device 1 is unaffected by device 2's login.
  expect(await page.getByText('Quick Errands').count()).toBe(1);
  await expect(notices(page)).toHaveText('');
});

test('two devices that each seed Quick Errands before either has synced it show one list and no notice', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const email = uniqueAuthedEmail('seed-race');
  const password = 'Checklist-New-Device-2026!';
  const fromOne = uniqueFolderName('From One');
  const fromTwo = uniqueFolderName('From Two');

  // Device 1 seeds, but its push of the seed doesn't arrive, so device 2 finds an account with no folder.
  let blocked = true;
  await page.route('**/api/sync/sync', (route) => {
    const req = route.request();
    const body = pushBody(req.postDataBuffer(), req.headers()['content-encoding']);
    return blocked && body.includes('Quick Errands') ? route.abort() : route.continue();
  });
  await signUpAndSignIn(page, { email, password, name: 'Seed Tester' });
  await expect(page.getByText('Quick Errands')).toHaveCount(1, { timeout: 30_000 });

  const device2 = await browser.newContext();
  const page2 = await device2.newPage();
  try {
    const seededByTwo = waitForFolderPush(page2, 'Quick Errands');
    await signInWithEmail(page2, { email, password });
    await seededByTwo;

    const seededByOne = waitForFolderPush(page, 'Quick Errands');
    blocked = false;
    await seededByOne;

    // A folder from each device reaching the other shows that both have synced since.
    await createFolderIn(page, null, fromOne);
    await expect(folderRow(page2, fromOne)).toBeVisible({ timeout: 60_000 });
    await createFolderIn(page2, null, fromTwo);
    await expect(folderRow(page, fromTwo)).toBeVisible({ timeout: 60_000 });
    for (const device of [page, page2]) {
      await expect(device.getByText('Quick Errands')).toHaveCount(1);
      await expect(notices(device)).toHaveText('');
    }
  } finally {
    await device2.close();
  }
});

test('a folder made while signed out keeps its list and item after sign-in, on every device', async ({
  page,
  browser,
}) => {
  test.slow();
  const folder = uniqueFolderName('Signed Out Folder');
  const list = uniqueFolderName('Signed Out List');
  const item = uniqueFolderName('anon item');
  const email = uniqueAuthedEmail('signed-out-folder');
  const password = 'Checklist-New-Device-2026!';

  await page.goto('/');
  await createFolderIn(page, null, folder);
  await createListIn(page, folder, list);
  await expectNested(page, folder, list);
  await addItem(page, list, item);

  await signUpAndSignIn(page, { email, password, name: 'Signed Out Tester' });
  await expect(folderRow(page, folder)).toBeVisible({ timeout: 30_000 });
  await expectNested(page, folder, list);
  await clickRow(page, list);
  await expect(page.getByText(item).first()).toBeVisible();

  const device2 = await browser.newContext();
  const page2 = await device2.newPage();
  try {
    await signInWithEmail(page2, { email, password });
    await expect(folderRow(page2, folder)).toBeVisible({ timeout: 60_000 });
    await expectNested(page2, folder, list);
    await clickRow(page2, list);
    await expect(page2.getByText(item).first()).toBeVisible({ timeout: 30_000 });
  } finally {
    await device2.close();
  }
});

async function openProfile(page: Page): Promise<void> {
  await page.locator('header').first().getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Profile' }).click();
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
}

const setting = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${name}`) });

test("a second device's sign-in keeps the account's settings", async ({ page, browser }) => {
  test.slow();
  const email = uniqueAuthedEmail('settings');
  const password = 'Checklist-New-Device-2026!';

  // The browser opened signed out first, so a new account must still end up with the defaults.
  await signUpAndSignIn(page, { email, password, name: 'Settings Tester' });
  await expect(page.getByText('Quick Errands')).toHaveCount(1, { timeout: 30_000 });
  await openProfile(page);
  await expect(setting(page, 'Autocomplete')).toContainText('Off');
  await expect(setting(page, 'Auto-categorize')).toContainText('On');

  // The domain is written last, so the push that carries it ends the wait for both.
  const pushed = waitForFolderPush(page, 'grocery');
  await setting(page, 'Auto-categorize').click();
  await setting(page, 'Autocomplete').click();
  await page.getByRole('menuitemradio', { name: 'Grocery' }).click();
  await pushed;
  await page.keyboard.press('Escape');
  // The dialog reads the settings as it opens.
  await openProfile(page);
  await expect(setting(page, 'Autocomplete')).toContainText('Grocery');
  await expect(setting(page, 'Auto-categorize')).toContainText('Off');
  await page.keyboard.press('Escape');

  const device2 = await browser.newContext();
  const page2 = await device2.newPage();
  try {
    await page2.goto('/');
    await page2.waitForLoadState('networkidle');
    await signInWithEmail(page2, { email, password });
    await expect(page2.getByText('Quick Errands')).toHaveCount(1, { timeout: 30_000 });

    // A folder from device 2 reaching device 1 shows that both have synced since the sign-in.
    const folder = uniqueFolderName('Settings Synced');
    await createFolderIn(page2, null, folder);
    await expect(folderRow(page, folder)).toBeVisible({ timeout: 60_000 });
    for (const device of [page, page2]) {
      await openProfile(device);
      await expect(setting(device, 'Autocomplete')).toContainText('Grocery');
      await expect(setting(device, 'Auto-categorize')).toContainText('Off');
    }
  } finally {
    await device2.close();
  }
});
