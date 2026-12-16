/**
 * What each role in a shared folder can and cannot do, with two real accounts: a reader's screen,
 * a writer's archive without a permanent delete, a drag of a shared folder, and a list a writer
 * added offline to a folder its owner then deleted.
 */
import { expect, test } from '@playwright/test';
import { acceptInvite, newPerson, type Person, shareFolder } from './helpers/accounts';
import { uniqueFolderName } from './helpers/folder-name';
import {
  addItem,
  createFolderIn,
  createListIn,
  deleteForGood,
  dragFixedRowTo,
  expectNested,
  folderRow,
  nextSyncDone,
  notices,
  openRowMenu,
  clickRow,
  sharedSection,
  showArchivedLists,
  topLevelNames,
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

test('a list added offline to a folder that is then deleted can be placed at the top level', async () => {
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

  await deleteForGood(ann.page, folder);
  await nextSyncDone(ann.page);

  await bo.ctx.setOffline(false);
  const unplaced = bo.page.getByRole('region', { name: "Couldn't be placed" });
  await expect(unplaced).toContainText(list, { timeout: 60_000 });
  await expect(unplaced).toContainText('That folder was deleted');
  await bo.page.getByRole('button', { name: `Choose a folder for ${list}` }).click();
  await bo.page.getByRole('button', { name: `Move ${list} here` }).click();

  await expect(unplaced).toHaveCount(0);
  await expect.poll(() => topLevelNames(bo.page)).toContain(list);
  await expect(folderRow(bo.page, folder)).toHaveCount(0, { timeout: 30_000 });
  await clickRow(bo.page, list);
  await expect(bo.page.getByText(item).first()).toBeVisible();
});
