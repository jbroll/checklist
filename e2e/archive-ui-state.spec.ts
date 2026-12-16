/**
 * Archive UI State Tests
 *
 * The button-visibility / "Show Archived Lists" toggle tests run against the real rowboat app
 * (rendered by the /test page, which exposes window.testExports). Archive and unarchive write
 * the folder's own row; what is under it is hidden with it. The service-seeded tests seed through
 * window.__testServices.
 */

import { expect, test } from './fixtures/base';

test.describe('Archive UI State Management', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/test');
    await page.waitForFunction(() => window.__testServices !== undefined, {
      timeout: 10000,
    });

    // Wait for the main UI to be visible
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({
      timeout: 10000,
    });
  });

  test('should show New Folder/List buttons when in normal view', async ({ page }) => {
    // Verify New Folder and New List buttons are visible initially
    await expect(page.getByRole('button', { name: /new folder/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /new list/i })).toBeVisible();
  });

  test('should show New Folder/List buttons even when archived view is enabled', async ({
    page,
  }) => {
    // Verify New Folder and New List buttons are visible initially
    await expect(page.getByRole('button', { name: /new folder/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /new list/i })).toBeVisible();

    // Open the More options dropdown (in header)
    await page.locator('header').getByLabel('More options').click();

    // Enable "Show Archived Lists" view
    await page.getByRole('menuitemcheckbox', { name: /show archived lists/i }).click();

    // New Folder and New List buttons should still be visible
    // (users can create new items while viewing archived)
    await expect(page.getByRole('button', { name: /new folder/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /new list/i })).toBeVisible();
  });

  test('should toggle archived lists view', async ({ page }) => {
    // Open menu and enable archived view (in header)
    await page.locator('header').getByLabel('More options').click();
    const checkbox = page.getByRole('menuitemcheckbox', { name: /show archived lists/i });
    await expect(checkbox).toHaveAttribute('aria-checked', 'false');
    await checkbox.click();

    // Re-open menu and verify it's now checked
    await page.locator('header').getByLabel('More options').click();
    await expect(
      page.getByRole('menuitemcheckbox', { name: /show archived lists/i }),
    ).toHaveAttribute('aria-checked', 'true');

    // Toggle off
    await page.getByRole('menuitemcheckbox', { name: /show archived lists/i }).click();

    // Re-open menu and verify it's unchecked
    await page.locator('header').getByLabel('More options').click();
    await expect(
      page.getByRole('menuitemcheckbox', { name: /show archived lists/i }),
    ).toHaveAttribute('aria-checked', 'false');
  });

  test('should recursively delete folder contents when deleting archived folder', async ({
    page,
  }) => {
    // Create a folder with a template inside
    const { folderId, templateId } = await page.evaluate(async () => {
      const folder = await window.__testServices!.directory.create('Parent Folder', false);
      const template = await window.__testServices!.directory.create(
        'Child Template',
        true,
        folder.path,
      );
      return { folderId: folder.entryId, templateId: template.entryId };
    });

    // Verify both exist
    let folderExists = await page.evaluate((id) => {
      const entry = window.__testServices!.directory.get(id);
      return entry !== null;
    }, folderId);
    expect(folderExists).toBe(true);

    let templateExists = await page.evaluate((id) => {
      const entry = window.__testServices!.directory.get(id);
      return entry !== null;
    }, templateId);
    expect(templateExists).toBe(true);

    // Archive the folder
    await page.evaluate(async (id) => {
      await window.__testServices!.directory.archive(id);
    }, folderId);

    // Delete the folder
    await page.evaluate(async (id) => {
      await window.__testServices!.directory.delete(id);
    }, folderId);

    // Verify folder and template are both deleted
    folderExists = await page.evaluate((id) => {
      const entry = window.__testServices!.directory.get(id);
      return entry !== null;
    }, folderId);

    templateExists = await page.evaluate((id) => {
      const entry = window.__testServices!.directory.get(id);
      return entry !== null;
    }, templateId);

    expect(folderExists).toBe(false);
    expect(templateExists).toBe(false);
  });

  test('archiving a parent folder leaves the flag of its children alone', async ({ page }) => {
    // Create a folder with a template inside
    const { folderId, templateId } = await page.evaluate(async () => {
      const folder = await window.__testServices!.directory.create('Parent Folder', false);
      const template = await window.__testServices!.directory.create(
        'Child Template',
        true,
        folder.path,
      );
      return { folderId: folder.entryId, templateId: template.entryId };
    });

    // Verify both are not archived initially
    let folderEntry = await page.evaluate((id) => {
      return window.__testServices!.directory.get(id);
    }, folderId);
    let templateEntry = await page.evaluate((id) => {
      return window.__testServices!.directory.get(id);
    }, templateId);

    expect(folderEntry?.archived).toBe(false);
    expect(templateEntry?.archived).toBe(false);

    // Archive the parent folder
    await page.evaluate(async (id) => {
      await window.__testServices!.directory.archive(id);
    }, folderId);

    // Only the parent's row changed
    folderEntry = await page.evaluate((id) => {
      return window.__testServices!.directory.get(id);
    }, folderId);
    templateEntry = await page.evaluate((id) => {
      return window.__testServices!.directory.get(id);
    }, templateId);

    expect(folderEntry?.archived).toBe(true);
    expect(templateEntry?.archived).toBe(false);
  });

  test('a child archived on its own stays archived when its parent is unarchived', async ({ page }) => {
    // Create a folder with a template inside, then archive each on its own
    const { folderId, templateId } = await page.evaluate(async () => {
      const folder = await window.__testServices!.directory.create('Parent Folder', false);
      const template = await window.__testServices!.directory.create(
        'Child Template',
        true,
        folder.path,
      );
      await window.__testServices!.directory.archive(template.entryId);
      await window.__testServices!.directory.archive(folder.entryId);
      return { folderId: folder.entryId, templateId: template.entryId };
    });

    // Verify both are archived
    let folderEntry = await page.evaluate((id) => {
      return window.__testServices!.directory.get(id);
    }, folderId);
    let templateEntry = await page.evaluate((id) => {
      return window.__testServices!.directory.get(id);
    }, templateId);

    expect(folderEntry?.archived).toBe(true);
    expect(templateEntry?.archived).toBe(true);

    // Unarchive the parent folder
    await page.evaluate(async (id) => {
      await window.__testServices!.directory.unarchive(id);
    }, folderId);

    // Only the parent's row changed
    folderEntry = await page.evaluate((id) => {
      return window.__testServices!.directory.get(id);
    }, folderId);
    templateEntry = await page.evaluate((id) => {
      return window.__testServices!.directory.get(id);
    }, templateId);

    expect(folderEntry?.archived).toBe(false);
    expect(templateEntry?.archived).toBe(true);
  });
});
