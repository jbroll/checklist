/**
 * Authed folders e2e — distinct from smoke.spec.ts's anonymous-mode smoke: this signs up a
 * real email/password account (via CHECKLIST_TEST_AUTH, see e2e/helpers/rowboat-auth.ts),
 * creates a folder as that authenticated user, reloads, and asserts the folder persisted —
 * i.e. it round-tripped through the rowboat backend (server-synced), not just localStorage.
 *
 * Since the C+D cutover that round-trip is CROSS-ORIGIN: the browser syncs to hosted
 * rowboat's <base>/{sync,pull} under a Bearer JWT, with the
 * CheckList backend serving no data plane at all. The assertions at the end are what make this a
 * cutover test rather than a persistence test — a regression that quietly re-homed sync on
 * CheckList's own origin would still persist the folder, and would still pass without them.
 */
import { expect, test } from '@playwright/test';
import { uniqueFolderName } from './helpers/folder-name';
import { createFolder, waitForFolderPush } from './helpers/invite-helper';
import {
  signInWithEmail,
  signUpAndSignIn,
  uniqueAuthedEmail,
  waitForAuthedShell,
} from './helpers/rowboat-auth';
import {
  createFolderIn,
  createListIn,
  deleteForGood,
  dragRowTo,
  expectNested,
  folderRow,
  reorderZone,
  showArchivedLists,
  topLevelNames,
  waitForRemovePush,
} from './helpers/tree';

test('authed user creates a folder and it persists across reload', async ({ page }) => {
  page.on('console', async (m) => {
    const args = await Promise.all(
      m.args().map((a) => a.jsonValue().catch(() => '<unserializable>')),
    );
    console.log('[console]', m.type(), m.text(), JSON.stringify(args).slice(0, 1000));
  });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('requestfailed', (r) => console.log('[requestfailed]', r.url(), r.failure()?.errorText));
  page.on('response', async (r) => {
    if (r.url().includes('/api/')) {
      const status = r.status();
      let body = '';
      if (status >= 400) {
        body = await r.text().catch(() => '<no body>');
      }
      console.log('[response]', status, r.url(), body.slice(0, 2000));
    }
  });
  const syncRequests: { url: string; hasBearer: boolean }[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/sync')) {
      syncRequests.push({
        url: r.url(),
        hasBearer: (r.headers().authorization ?? '').startsWith('Bearer '),
      });
      console.log('[request]', r.method(), r.url(), (r.postData() ?? '').slice(0, 2000));
    }
  });
  const email = uniqueAuthedEmail('folders-authed');
  const folderName = uniqueFolderName('Authed Folder');

  await signUpAndSignIn(page, { email, password: 'Checklist-Authed-Test-2026!', name: 'Authed Tester' });

  await createFolder(page, folderName);

  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByText(folderName).first()).toBeVisible({ timeout: 20000 });

  // The cutover assertion: sync left CheckList's origin for rowboat's, carrying a Bearer JWT.
  expect(syncRequests.length).toBeGreaterThan(0);
  expect(syncRequests.every((r) => r.hasBearer)).toBe(true);
  expect(syncRequests.every((r) => r.url.includes('/db/'))).toBe(true);
  expect(syncRequests.some((r) => r.url.startsWith('http://localhost:3020/'))).toBe(true);
});

test('dragging a folder between two siblings reorders them and the order survives a reload', async ({
  page,
}) => {
  const [a, b, c] = ['A', 'B', 'C'].map((letter) => uniqueFolderName(`Order ${letter}`));
  await signUpAndSignIn(page, {
    email: uniqueAuthedEmail('folders-reorder'),
    password: 'Checklist-Authed-Test-2026!',
    name: 'Reorder Tester',
  });
  for (const name of [a, b, c]) await createFolderIn(page, null, name);
  const before = await topLevelNames(page);
  expect(before.slice(-3)).toEqual([a, b, c]);

  // Drop strips sit before the first row and after every row: the one after B is the third after the first.
  await dragRowTo(page, a, () => reorderZone(page, before.indexOf(b) + 1));
  const expected = [...before.slice(0, -3), b, a, c];
  await expect.poll(() => topLevelNames(page)).toEqual(expected);

  await page.reload();
  await waitForAuthedShell(page);
  await expect.poll(() => topLevelNames(page)).toEqual(expected);
});

test('a folder dropped on a list stays where it is, and one dropped beside the list moves there', async ({
  page,
}) => {
  const list = uniqueFolderName('Drop List');
  const next = uniqueFolderName('Next Folder');
  const mover = uniqueFolderName('Moved Folder');
  await signUpAndSignIn(page, {
    email: uniqueAuthedEmail('folders-drop-on-list'),
    password: 'Checklist-Authed-Test-2026!',
    name: 'Drop Tester',
  });
  await createListIn(page, null, list);
  await createFolderIn(page, null, next);
  await createFolderIn(page, null, mover);
  const before = await topLevelNames(page);
  expect(before.slice(-3)).toEqual([list, next, mover]);

  await dragRowTo(page, mover, () => folderRow(page, list));
  expect(await topLevelNames(page)).toEqual(before);

  await dragRowTo(page, mover, () => reorderZone(page, before.indexOf(list) + 1));
  await expect
    .poll(() => topLevelNames(page))
    .toEqual([...before.slice(0, -3), list, mover, next]);
});

test('folders created, moved and deleted offline show on a second device after reconnecting', async ({
  page,
  browser,
}) => {
  test.slow();
  const email = uniqueAuthedEmail('folders-offline');
  const password = 'Checklist-Authed-Test-2026!';
  const kept = uniqueFolderName('Kept');
  const doomed = uniqueFolderName('Doomed');
  const fresh = uniqueFolderName('Fresh');
  await signUpAndSignIn(page, { email, password, name: 'Offline Tester' });
  const pushed = Promise.all([waitForFolderPush(page, kept), waitForFolderPush(page, doomed)]);
  await createFolderIn(page, null, kept);
  await createFolderIn(page, null, doomed);
  await pushed;

  const device2 = await browser.newContext();
  const page2 = await device2.newPage();
  try {
    await signInWithEmail(page2, { email, password });
    await expect(folderRow(page2, kept)).toBeVisible({ timeout: 30_000 });
    await expect(folderRow(page2, doomed)).toBeVisible();

    await page.context().setOffline(true);
    await createFolderIn(page, null, fresh);
    await dragRowTo(page, kept, () => folderRow(page, fresh));
    await expect(folderRow(page, kept)).toHaveCount(0);
    const removed = waitForRemovePush(page);
    await deleteForGood(page, doomed);
    await page.context().setOffline(false);
    await removed;

    await expect(folderRow(page2, fresh)).toBeVisible({ timeout: 60_000 });
    await expectNested(page2, fresh, kept);
    // Archived folders are hidden by default, so the archive alone would empty the row.
    await showArchivedLists(page2, true);
    await expect(folderRow(page2, doomed)).toHaveCount(0, { timeout: 60_000 });
  } finally {
    await device2.close();
  }
});
