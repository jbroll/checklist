/**
 * What each role in a shared folder can and cannot do, with two real accounts: a reader's screen,
 * a writer's archive without a permanent delete, drags of a shared folder and of a list out of one,
 * and a list a writer added offline to a folder its owner then deleted.
 */
import { expect, test } from '@playwright/test';
import { acceptInvite, newPerson, type Person, shareFolder } from './helpers/accounts';
import { uniqueFolderName } from './helpers/folder-name';
import { waitForFolderPush } from './helpers/invite-helper';
import { signInWithEmail } from './helpers/rowboat-auth';
import {
  addItem,
  createFolderIn,
  createListIn,
  deleteForGood,
  dragFixedRowTo,
  dragRowTo,
  expectNested,
  folderRow,
  notices,
  openRowMenu,
  renameRow,
  clickRow,
  sharedSection,
  showArchivedLists,
  topLevelNames,
  waitForRemovePush,
} from './helpers/tree';

test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

let ann: Person;
let bo: Person;

test.beforeAll(async ({ browser }) => {
  ann = await newPerson(browser, 'roles-ann');
  bo = await newPerson(browser, 'roles-bo');
});

test.afterAll(async () => {
  await ann?.ctx.close();
  await bo?.ctx.close();
});

test('a reader sees no write actions and opening a list creates no session', async () => {
  const folder = uniqueFolderName('Reader Folder');
  const filled = uniqueFolderName('Filled List');
  const untouched = uniqueFolderName('Untouched List');
  const item = uniqueFolderName('milk');
  await createFolderIn(ann.page, null, folder);
  await createListIn(ann.page, folder, filled);
  await createListIn(ann.page, folder, untouched);
  await expectNested(ann.page, folder, filled);
  await addItem(ann.page, filled, item);
  await acceptInvite(bo.page, await shareFolder(ann.page, folder, bo.email, 'reader'));

  await expectNested(bo.page, folder, filled);
  await expectNested(bo.page, folder, untouched);
  await expect(folderRow(bo.page, folder).getByRole('button', { name: 'More options' })).toHaveCount(0);
  await clickRow(bo.page, folder);
  await expect(bo.page.getByRole('button', { name: 'New list', exact: true })).toHaveCount(0);
  await expect(bo.page.getByRole('button', { name: 'New folder', exact: true })).toHaveCount(0);

  await clickRow(bo.page, untouched);
  await expect(bo.page.getByText('Read-only: you can see this list but not change it.')).toBeVisible();
  await expect(bo.page.getByText('No items in this list yet.')).toBeVisible();
  await bo.page.getByRole('button', { name: 'Done', exact: true }).click();

  await clickRow(bo.page, filled);
  await expect(bo.page.getByText(item).first()).toBeVisible();
  await expect(bo.page.getByText('Read-only: you can see this list but not change it.')).toBeVisible();
  await expect(bo.page.getByRole('button', { name: /add and edit items/i })).toHaveCount(0);
  await expect(bo.page.getByRole('button', { name: 'New', exact: true })).toHaveCount(0);
  await bo.page.getByRole('button', { name: 'Done', exact: true }).click();

  // A later list from Ann reaching Bo shows that a sync round has run since he opened both.
  const later = uniqueFolderName('Later List');
  await createListIn(ann.page, folder, later);
  await expectNested(bo.page, folder, later);
  await expect(folderRow(bo.page, untouched).getByRole('button', { name: /^(Expand|Collapse)$/ })).toHaveCount(0);
  await expect(notices(bo.page)).toHaveText('');
});

test('a list opened before the role is known gets a session for a writer and none for a reader', async ({ browser }) => {
  const readFolder = uniqueFolderName('Early Read');
  const readList = uniqueFolderName('Early Read List');
  const writeFolder = uniqueFolderName('Early Write');
  const writeList = uniqueFolderName('Early Write List');
  const later = uniqueFolderName('Early Later');
  for (const [folder, list, role] of [
    [readFolder, readList, 'reader'],
    [writeFolder, writeList, 'writer'],
  ] as const) {
    await createFolderIn(ann.page, null, folder);
    await createListIn(ann.page, folder, list);
    await acceptInvite(bo.page, await shareFolder(ann.page, folder, bo.email, role));
  }

  const device = await browser.newContext();
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const page = await device.newPage();
    await page.route('**/api/sync/roles', async (route) => {
      await released;
      await route.continue();
    });
    const unknown = page.getByText("Your access to this list isn't known yet.");
    const done = page.getByRole('button', { name: 'Done', exact: true });
    await signInWithEmail(page, { email: bo.email, password: bo.password });
    await expectNested(page, readFolder, readList);
    await clickRow(page, readList);
    await expect(unknown).toBeVisible();
    await done.click();
    await expectNested(page, writeFolder, writeList);
    await clickRow(page, writeList);
    await expect(unknown).toBeVisible();

    release();
    await expect(page.getByRole('button', { name: /add and edit items/i })).toBeVisible();
    await done.click();

    await expectNested(page, readFolder, readList);
    await clickRow(page, readList);
    await expect(page.getByText('Read-only: you can see this list but not change it.')).toBeVisible();
    await done.click();

    // A later list from Ann reaching this device shows that a sync round has run since.
    await createListIn(ann.page, readFolder, later);
    await expectNested(page, readFolder, later);
    await expect(folderRow(page, readList).getByRole('button', { name: /^(Expand|Collapse)$/ })).toHaveCount(0);
    await expect(notices(page)).toHaveText('');

    await expectNested(ann.page, writeFolder, writeList);
    await folderRow(ann.page, writeList).getByRole('button', { name: 'Expand' }).click();
    // Session rows show only under an open list, and this is the only open one.
    await expect(ann.page.getByRole('button', { name: /^today/ })).toHaveCount(1);
  } finally {
    release();
    await device.close();
  }
});

test('a writer can archive a shared top folder but not delete it, and its contents stay', async () => {
  const folder = uniqueFolderName('Writer Folder');
  const list = uniqueFolderName('Writer List');
  const item = uniqueFolderName('bread');
  await createFolderIn(ann.page, null, folder);
  await createListIn(ann.page, folder, list);
  await expectNested(ann.page, folder, list);
  await addItem(ann.page, list, item);
  await acceptInvite(bo.page, await shareFolder(ann.page, folder, bo.email, 'writer'));
  await expectNested(bo.page, folder, list);

  await openRowMenu(bo.page, folder);
  await expect(bo.page.getByRole('menuitem', { name: 'Archive', exact: true })).toBeVisible();
  await bo.page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
  await bo.page.getByRole('dialog').getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(folderRow(bo.page, folder)).toHaveCount(0);

  await showArchivedLists(bo.page, true);
  await openRowMenu(bo.page, folder);
  await expect(bo.page.getByRole('menuitem', { name: 'Restore', exact: true })).toBeVisible();
  await expect(bo.page.getByRole('menuitem', { name: 'Delete', exact: true })).toHaveCount(0);
  await bo.page.keyboard.press('Escape');
  await showArchivedLists(bo.page, false);

  await expect(folderRow(ann.page, folder)).toHaveCount(0, { timeout: 60_000 });
  await showArchivedLists(ann.page, true);
  await expectNested(ann.page, folder, list);
  await clickRow(ann.page, list);
  await expect(ann.page.getByText(item).first()).toBeVisible();
  await ann.page.getByRole('button', { name: 'Done', exact: true }).click();
  await showArchivedLists(ann.page, false);
});

test('dragging a shared folder onto one of my own changes nothing for either account', async () => {
  const shared = uniqueFolderName('Dragged Shared');
  const own = uniqueFolderName('Bo Own');
  const marker = uniqueFolderName('Bo Marker');
  await createFolderIn(ann.page, null, shared);
  await acceptInvite(bo.page, await shareFolder(ann.page, shared, bo.email, 'writer'));
  await expect(sharedSection(bo.page).getByText(shared)).toBeVisible({ timeout: 30_000 });
  await createFolderIn(bo.page, null, own);

  await dragFixedRowTo(bo.page, shared, folderRow(bo.page, own));

  // Bo's list in the shared folder reaching Ann shows that his side has synced since the drag.
  await createListIn(bo.page, shared, marker);
  await expectNested(ann.page, shared, marker);
  await expect(sharedSection(bo.page).getByText(shared)).toBeVisible();
  await expect(folderRow(bo.page, own).getByRole('button', { name: /^(Expand|Collapse)$/ })).toHaveCount(0);
  await expect(notices(bo.page)).toHaveText('');
  expect(await topLevelNames(ann.page)).toContain(shared);
});

test('dragging a list out of a shared folder onto one of my own is refused, and an own list still moves', async () => {
  const shared = uniqueFolderName('Drop Shared');
  const inner = uniqueFolderName('Inner List');
  const own = uniqueFolderName('Drop Own');
  const mover = uniqueFolderName('Own List');
  const renamed = uniqueFolderName('Inner Renamed');
  await createFolderIn(ann.page, null, shared);
  await createListIn(ann.page, shared, inner);
  await acceptInvite(bo.page, await shareFolder(ann.page, shared, bo.email, 'writer'));
  await expectNested(bo.page, shared, inner);
  await createFolderIn(bo.page, null, own);
  await createListIn(bo.page, null, mover);

  await dragRowTo(bo.page, mover, () => folderRow(bo.page, own));
  await expectNested(bo.page, own, mover);

  await dragRowTo(bo.page, inner, () => folderRow(bo.page, own));

  // Bo's rename reaching Ann shows that his side has synced since the drag.
  await renameRow(bo.page, inner, renamed);
  await expectNested(ann.page, shared, renamed);
  await expectNested(bo.page, shared, renamed);
  await expectNested(bo.page, own, mover);
  await expect(notices(bo.page)).toHaveText('');
  await expect(notices(ann.page)).toHaveText('');
});

test('a list added offline to a folder that is then deleted can be placed at the top level', async ({ browser }) => {
  const folder = uniqueFolderName('Doomed Folder');
  const warm = uniqueFolderName('Warm Up');
  const list = uniqueFolderName('Offline List');
  const item = uniqueFolderName('eggs');
  await createFolderIn(ann.page, null, folder);
  await acceptInvite(bo.page, await shareFolder(ann.page, folder, bo.email, 'writer'));
  await expect(sharedSection(bo.page).getByText(folder)).toBeVisible({ timeout: 30_000 });
  // The list screen loads on first use, which cannot happen offline.
  await createListIn(bo.page, null, warm);
  await addItem(bo.page, warm, uniqueFolderName('warm item'));

  await bo.ctx.setOffline(true);
  await createListIn(bo.page, folder, list);
  await expectNested(bo.page, folder, list);
  await addItem(bo.page, list, item);

  const removed = waitForRemovePush(ann.page);
  await deleteForGood(ann.page, folder);
  await removed;

  await bo.ctx.setOffline(false);
  const unplaced = bo.page.getByRole('region', { name: "Couldn't be placed" });
  await expect(unplaced).toContainText(list, { timeout: 60_000 });
  await expect(unplaced).toContainText('That folder was deleted');
  await bo.page.getByRole('button', { name: `Choose a folder for ${list}` }).click();
  const placed = waitForFolderPush(bo.page, list);
  await bo.page.getByRole('button', { name: `Move ${list} here` }).click();
  await placed;

  await expect(unplaced).toHaveCount(0);
  await expect.poll(() => topLevelNames(bo.page)).toContain(list);
  await expect(folderRow(bo.page, folder)).toHaveCount(0, { timeout: 30_000 });
  await clickRow(bo.page, list);
  await expect(bo.page.getByText(item).first()).toBeVisible();

  const device2 = await browser.newContext();
  try {
    const page2 = await device2.newPage();
    await signInWithEmail(page2, { email: bo.email, password: bo.password });
    await expect.poll(() => topLevelNames(page2), { timeout: 60_000 }).toContain(list);
    await expect(folderRow(page2, folder)).toHaveCount(0);
    await clickRow(page2, list);
    await expect(page2.getByText(item).first()).toBeVisible({ timeout: 30_000 });
    await page2.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(notices(page2)).toHaveText('');
  } finally {
    await device2.close();
  }
});
