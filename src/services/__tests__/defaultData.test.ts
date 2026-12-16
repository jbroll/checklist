import { describe, expect, it } from 'vitest';
import type { FolderRow } from '@/schema/folder';
import { parseFolderRow } from '@/schema/folderData';
import { makeGraph } from '@/test/rowboat';
import { seedDefaultFolders, shouldSeedDefaultFolders } from '../defaultData';

async function seedFor(accountId: string): Promise<FolderRow> {
  const g = makeGraph();
  await seedDefaultFolders(g, accountId);
  expect(g.folder.all()).toHaveLength(1);
  return parseFolderRow(g.folder.all()[0].$data);
}

describe('defaultData', () => {
  it('seeds Quick Errands as a top-level template with 6 pre-selected items', async () => {
    const row = await seedFor('user-1');
    expect(row).toMatchObject({
      id: 'quick-errands-user-1',
      name: 'Quick Errands',
      type: 'template-folder',
      parent_id: null,
      created_by: 'user-1',
    });
    expect(row.items.map((i) => i.name)).toEqual([
      'Bank',
      'Dry cleaning',
      'Grocery store',
      'Post office',
      'Gas station',
      'Pharmacy',
    ]);
    row.items.forEach((item, index) => {
      expect(item.path).toBe(item.name);
      expect(item.sortOrder).toBe(index);
      expect(row.default_items[item.id]).toBe(true);
    });
    expect(Object.keys(row.default_items)).toHaveLength(6);
  });

  it('is a no-op when a folder already exists', async () => {
    const g = makeGraph();
    await seedDefaultFolders(g, 'user-1');
    await seedDefaultFolders(g, 'user-1');
    expect(g.folder.all()).toHaveLength(1);
  });

  it('does not create a folder for anonymous users', async () => {
    const g = makeGraph();
    await seedDefaultFolders(g, 'anon', true);
    expect(g.folder.all()).toHaveLength(0);
  });

  it('shouldSeedDefaultFolders is false for anonymous users even with zero folders', () => {
    expect(shouldSeedDefaultFolders({ isAnonymous: true, totalFolderCount: 0 })).toBe(false);
    expect(shouldSeedDefaultFolders({ isAnonymous: true, totalFolderCount: 5 })).toBe(false);
  });

  it('shouldSeedDefaultFolders is true for a fresh account with zero folder rows', () => {
    expect(shouldSeedDefaultFolders({ isAnonymous: false, totalFolderCount: 0 })).toBe(true);
  });

  it('shouldSeedDefaultFolders is false when the store holds folders or tombstones', () => {
    expect(shouldSeedDefaultFolders({ isAnonymous: false, totalFolderCount: 1 })).toBe(false);
    expect(shouldSeedDefaultFolders({ isAnonymous: false, totalFolderCount: 3 })).toBe(false);
  });

  it('two devices seeding one account write the same row, group and item ids', async () => {
    const a = await seedFor('user-1');
    const b = await seedFor('user-1');
    expect(b.id).toBe(a.id);
    expect(b.owner_group_id).toBe(a.owner_group_id);
    expect(b.items.map((i) => i.id)).toEqual(a.items.map((i) => i.id));
  });

  it('keeps the seeds of two accounts apart', async () => {
    const a = await seedFor('user-1');
    const b = await seedFor('user-2');
    expect(b.id).not.toBe(a.id);
    expect(b.owner_group_id).not.toBe(a.owner_group_id);
  });
});
