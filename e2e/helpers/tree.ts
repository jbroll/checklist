/**
 * Drives the folder tree through its real controls: creating, opening, menus, deleting and
 * dragging. Rows are found by their exact name, so names must be unique (uniqueFolderName).
 */
import { gunzipSync } from 'node:zlib';
import { expect, type Locator, type Page } from '@playwright/test';

const ROW = 'div.group[style*="padding-left"]';
const ZONE = 'div.relative.transition-all';

export const folderRow = (page: Page, name: string): Locator =>
  page.locator(ROW).filter({ has: page.getByText(name, { exact: true }) });

export const sharedSection = (page: Page): Locator =>
  page.getByRole('region', { name: 'Shared with me' });

export const notices = (page: Page): Locator => page.getByTestId('folder-notices');

const draggable = (page: Page, name: string): Locator =>
  folderRow(page, name).locator('[aria-roledescription="draggable"]');

async function confirm(page: Page, button: string): Promise<void> {
  await page.getByRole('dialog').getByRole('button', { name: button, exact: true }).click();
}

async function clearSelection(page: Page): Promise<void> {
  await page.getByRole('button', { name: /return to main view/i }).click();
}

/** Clicks a row's name. Forced, because a row that can't be dragged is marked aria-disabled. */
export async function clickRow(page: Page, name: string): Promise<void> {
  await folderRow(page, name).locator('button', { hasText: name }).click({ force: true });
}

async function submitName(page: Page, open: string, submit: string, name: string): Promise<void> {
  await page.getByRole('button', { name: open, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill(name);
  await dialog.getByRole('button', { name: submit, exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Creates a folder at the top level, or inside `parent` once that is selected. */
export async function createFolderIn(
  page: Page,
  parent: string | null,
  name: string,
): Promise<void> {
  if (parent === null) await clearSelection(page);
  else await clickRow(page, parent);
  await submitName(page, 'New folder', 'Create Folder', name);
  if (parent === null) await expect(folderRow(page, name)).toBeVisible();
}

export async function createListIn(page: Page, parent: string | null, name: string): Promise<void> {
  if (parent === null) await clearSelection(page);
  else await clickRow(page, parent);
  await submitName(page, 'New list', 'Create List', name);
  if (parent === null) await expect(folderRow(page, name)).toBeVisible();
}

const isDirectChild = (page: Page, child: string, parent: string): Promise<boolean> =>
  page.evaluate(
    ([rowSelector, childName, parentName]) => {
      const rows = [...document.querySelectorAll<HTMLElement>(rowSelector)];
      const named = (n: string) =>
        rows.find((r) => r.querySelector('span.truncate')?.textContent === n);
      const level = (r: HTMLElement) => Number.parseInt(r.style.paddingLeft, 10) / 20;
      const c = named(childName);
      const p = named(parentName);
      const wrapper = p?.parentElement?.parentElement;
      return !!c && !!p && !!wrapper && wrapper.contains(c) && level(c) === level(p) + 1;
    },
    [ROW, child, parent],
  );

/** Opens `parent` as often as it takes and waits until `child` is shown directly under it. */
export async function expectNested(page: Page, parent: string, child: string): Promise<void> {
  await expect(async () => {
    const expand = folderRow(page, parent).getByRole('button', { name: 'Expand' });
    if (await expand.count()) await expand.click();
    expect(await isDirectChild(page, child, parent)).toBe(true);
  }).toPass({ timeout: 60_000 });
}

export const topLevelNames = (page: Page): Promise<string[]> =>
  page.evaluate(
    (rowSelector) =>
      [...document.querySelectorAll<HTMLElement>(rowSelector)]
        .filter(
          (r) => r.style.paddingLeft === '0px' && !r.closest('section[aria-label="Shared with me"]'),
        )
        .map((r) => r.querySelector('span.truncate')?.textContent ?? ''),
    ROW,
  );

export async function openRowMenu(page: Page, name: string): Promise<void> {
  const row = folderRow(page, name);
  await row.hover();
  await row.getByRole('button', { name: 'More options' }).click();
}

async function chooseRowAction(page: Page, name: string, item: string): Promise<void> {
  await openRowMenu(page, name);
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

export async function renameRow(page: Page, name: string, to: string): Promise<void> {
  await chooseRowAction(page, name, 'Rename');
  const input = page.locator(ROW).locator('input[type="text"]');
  await input.fill(to);
  await input.press('Enter');
  await expect(folderRow(page, to)).toBeVisible();
}

/** Sets "Show Archived Lists", which opening a list resets. */
export async function showArchivedLists(page: Page, shown: boolean): Promise<void> {
  await page.locator('header').getByLabel('More options').click();
  const item = page.getByRole('menuitemcheckbox', { name: /show archived lists/i });
  if ((await item.getAttribute('aria-checked')) === String(shown)) await page.keyboard.press('Escape');
  else await item.click();
}

/** Deletes a folder the way a person does: the first Delete archives it, the second removes it. */
export async function deleteForGood(page: Page, name: string): Promise<void> {
  await chooseRowAction(page, name, 'Delete');
  await confirm(page, 'Delete');
  await expect(folderRow(page, name)).toHaveCount(0);
  await showArchivedLists(page, true);
  await chooseRowAction(page, name, 'Delete');
  await confirm(page, 'Delete Permanently');
  await expect(folderRow(page, name)).toHaveCount(0);
  await showArchivedLists(page, false);
}

export const pushBody = (raw: Buffer | null, encoding: string | undefined): string =>
  raw ? (encoding === 'gzip' ? gunzipSync(raw) : raw).toString('utf8') : '';

/**
 * Resolves once a successful sync push carries a row removal. Register it before the delete is
 * confirmed: a round with nothing to send posts nothing, so a wait started afterwards can miss
 * the push that carried it.
 */
export function waitForRemovePush(page: Page, timeout = 60_000): Promise<unknown> {
  return page.waitForResponse(
    (res) => {
      const req = res.request();
      if (req.method() !== 'POST' || !req.url().endsWith('/api/sync/sync') || !res.ok()) return false;
      return pushBody(req.postDataBuffer(), req.headers()['content-encoding']).includes(
        '"__op":"remove"',
      );
    },
    { timeout },
  );
}

/** Opens a list, adds one item and returns to the tree. */
export async function addItem(page: Page, list: string, item: string): Promise<void> {
  await clickRow(page, list);
  await page.getByRole('button', { name: /add and edit items/i }).click();
  const input = page.getByPlaceholder(/item name/i);
  await input.fill(item);
  await input.press('Enter');
  await expect(page.getByText(item).first()).toBeVisible();
  const done = page.getByRole('button', { name: 'Done', exact: true });
  await done.click();
  await done.click();
  await expect(page.getByRole('button', { name: 'New folder', exact: true })).toBeVisible();
}

const centre = async (target: Locator): Promise<{ x: number; y: number }> => {
  const box = await target.boundingBox();
  if (!box) throw new Error('nothing to drag or drop on');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** The centre once a smooth scroll has ended. */
async function settledCentre(target: Locator): Promise<{ x: number; y: number }> {
  let at = await centre(target);
  await expect(async () => {
    const before = at;
    at = await centre(target);
    expect(at).toEqual(before);
  }).toPass({ timeout: 10_000 });
  return at;
}

/**
 * A real mouse drag of the row called `name`, from its middle to the middle of `destination`. The
 * destination is measured once the drag has started, because the drop strips exist only then, and
 * again after the move, because the tree scrolls by itself when the pointer is near its edge.
 */
export async function dragRowTo(
  page: Page,
  name: string,
  destination: () => Locator,
): Promise<void> {
  const source = draggable(page, name);
  await source.scrollIntoViewIfNeeded();
  const start = await settledCentre(source);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 12, start.y, { steps: 4 });
  await page.locator(ZONE).first().waitFor();
  await expect(async () => {
    const aim = await centre(destination());
    await page.mouse.move(aim.x, aim.y, { steps: 12 });
    const now = await centre(destination());
    expect(Math.abs(now.y - aim.y)).toBeLessThan(2);
  }).toPass({ timeout: 10_000 });
  await page.mouse.up();
  await afterDrop(page);
}

/**
 * The drag library swallows clicks for 50 ms after a drop, and its overlay, the copy of the row that
 * follows the pointer, lies over the rows while it animates to where the row now is. No person clicks
 * fast enough to meet either.
 */
const afterDrop = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
    const ending = document
      .getAnimations()
      .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Number.POSITIVE_INFINITY));
    await Promise.all(ending.map((a) => a.finished.catch(() => undefined)));
  });

/** The same drag for a row that can't be dragged: no strips appear, so the pointer goes straight to the target. */
export async function dragFixedRowTo(
  page: Page,
  name: string,
  destination: Locator,
): Promise<void> {
  const start = await centre(draggable(page, name));
  const target = await centre(destination);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 16 });
  await page.mouse.up();
  await afterDrop(page);
}

export const headerDropZone = (page: Page): Locator => page.locator('header').first();

/** The thin strips between sibling rows, shown while a row is dragged. */
export const reorderZone = (page: Page, index: number): Locator =>
  page.locator(ZONE).nth(index);
