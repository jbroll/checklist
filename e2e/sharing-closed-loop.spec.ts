/**
 * Sharing closed loop on the hosted data plane, with no mail infrastructure: Ann shares a folder
 * by copy-link, Bo signs up as the invited address and accepts, and Bo's own synced tree then
 * shows Ann's folder. That last assertion can only pass if the grant reached hosted rowboat's
 * RBAC and widened Bo's read scope. The tests after it run on the same two accounts: a nested
 * folder shared on its own, a writer's list reaching the owner, and a list moved out of a shared
 * folder. The GreenMail `invite` project covers the email path and self-excludes without mail
 * env, so this is what the default gate runs.
 */
import { expect, test } from '@playwright/test';
import { acceptInvite, newPerson, type Person, shareFolder } from './helpers/accounts';
import { uniqueFolderName } from './helpers/folder-name';
import {
  clickRow,
  createFolderIn,
  createListIn,
  dragRowTo,
  expectNested,
  folderRow,
  headerDropZone,
  notices,
  renameRow,
  sharedSection,
  topLevelNames,
} from './helpers/tree';

test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

let ann: Person;
let bo: Person;

test.beforeAll(async ({ browser }) => {
  ann = await newPerson(browser, 'share-ann');
  bo = await newPerson(browser, 'share-bo');
});

test.afterAll(async () => {
  await ann?.ctx.close();
  await bo?.ctx.close();
});

const FOLDER = uniqueFolderName('Shared Folder');

test('an invited user accepts and sees the shared folder', async () => {
  await createFolderIn(ann.page, null, FOLDER);
  await expect(sharedSection(bo.page).getByText(FOLDER)).toHaveCount(0);
  const invite = await shareFolder(ann.page, FOLDER, bo.email, 'writer');

  await acceptInvite(bo.page, invite);
  await expect(sharedSection(bo.page).getByText(FOLDER)).toBeVisible({ timeout: 30_000 });
});

test('a nested folder shared on its own shows under Shared with me without its parent', async () => {
  const parent = uniqueFolderName('Parent');
  const child = uniqueFolderName('Child');
  await createFolderIn(ann.page, null, parent);
  await createFolderIn(ann.page, parent, child);
  await expectNested(ann.page, parent, child);
  const invite = await shareFolder(ann.page, child, bo.email, 'reader');

  await acceptInvite(bo.page, invite);
  await expect(sharedSection(bo.page).getByText(child)).toBeVisible({ timeout: 30_000 });
  await expect(bo.page.getByText(parent)).toHaveCount(0);
  await expect(folderRow(bo.page, child)).toHaveCSS('padding-left', '0px');

  await expectNested(ann.page, parent, child);
});

test("a writer's new list in a shared folder reaches its owner", async () => {
  const list = uniqueFolderName('Bo List');
  await createListIn(bo.page, FOLDER, list);
  await expectNested(bo.page, FOLDER, list);

  await expectNested(ann.page, FOLDER, list);
  await expect(folderRow(ann.page, list)).toBeVisible();
});

test('a list moved out of a shared folder stops reaching the other account', async () => {
  const folder = uniqueFolderName('Move Folder');
  const list = uniqueFolderName('Moved List');
  const renamed = uniqueFolderName('Renamed List');
  const marker = uniqueFolderName('Marker List');
  await createFolderIn(ann.page, null, folder);
  await createListIn(ann.page, folder, list);
  const invite = await shareFolder(ann.page, folder, bo.email, 'writer');
  await acceptInvite(bo.page, invite);
  await expectNested(bo.page, folder, list);

  await expectNested(ann.page, folder, list);
  await dragRowTo(ann.page, list, () => headerDropZone(ann.page));
  await expect.poll(() => topLevelNames(ann.page)).toContain(list);

  const lostCopy = folderRow(bo.page, list);
  await expect(bo.page.getByText('No longer shared with you')).toBeVisible({ timeout: 60_000 });
  await expect(lostCopy.getByRole('button', { name: 'More options' })).toHaveCount(0);
  await clickRow(bo.page, list);
  await expect(bo.page.getByText('Read-only: you can see this list but not change it.')).toBeVisible();
  await bo.page.getByRole('button', { name: 'Done', exact: true }).click();

  // The list changes, then a list that is still shared is added. Bo getting the second proves
  // that Ann's changes have been through, so the first not arriving is not a matter of waiting.
  await renameRow(ann.page, list, renamed);
  await createListIn(ann.page, folder, marker);
  await expectNested(bo.page, folder, marker);
  await expect(folderRow(bo.page, list)).toBeVisible();
  await expect(bo.page.getByText(renamed)).toHaveCount(0);
  await expect(notices(bo.page)).toHaveText('');
});
