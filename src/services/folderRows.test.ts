import { describe, expect, it } from 'vitest';
import type { FolderRow } from '@/schema/folder';
import { makeFolderRow } from '@/test/folderRow';
import { makeGraph } from '@/test/rowboat';
import { exportToJson } from './export/exportService';
import {
  childrenOf,
  createFolder,
  createFolderWithId,
  findById,
  isArchivedInTree,
  newFolderColumns,
  seedGroupId,
} from './folderRows';
import { countUserLists } from './subscriptionService';
import { getAllTemplates } from './templateService';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const folder = (id: string, parent_id: string | null, extra: Partial<FolderRow> = {}) =>
  makeFolderRow({ id, name: id, type: 'folder', parent_id, ...extra });
const list = (id: string, parent_id: string | null, extra: Partial<FolderRow> = {}) =>
  makeFolderRow({ id, name: id, parent_id, ...extra });

describe('newFolderColumns', () => {
  it('gives each row its own lists', () => {
    expect(newFolderColumns().items).not.toBe(newFolderColumns().items);
  });
});

describe('seedGroupId', () => {
  it('makes one lowercase UUID per account', async () => {
    const id = await seedGroupId('user-1');
    expect(id).toMatch(UUID);
    expect(await seedGroupId('user-1')).toBe(id);
    expect(await seedGroupId('user-2')).not.toBe(id);
  });
});

describe('createFolderWithId', () => {
  const row = (id: string, parentId: string | null) => ({
    id,
    groupId: `group-${id}`,
    name: id,
    parentId,
    author: 'user-1',
    type: 'folder',
  });

  it('writes the given ids and columns, and sorts last among its siblings', async () => {
    const g = makeGraph();
    await createFolderWithId(g, row('z', null));
    const made = await createFolder(g, {
      name: 'made',
      parentId: null,
      author: 'user-1',
      type: 'folder',
    });
    await createFolderWithId(g, { ...row('a', null), show_zone_headings: true });

    expect(childrenOf(g, null).map((f) => f.id)).toEqual(['z', made, 'a']);
    expect(findById(g, 'a')).toMatchObject({
      owner_group_id: 'group-a',
      created_by: 'user-1',
      archived: false,
      show_zone_headings: true,
    });
  });

  it('rejects a missing parent', async () => {
    await expect(createFolderWithId(makeGraph(), row('a', 'gone'))).rejects.toThrow(
      'folder gone not found',
    );
  });
});

describe('childrenOf', () => {
  it('lists siblings by sort_key, not by creation', () => {
    const g = makeGraph({
      folder: [
        list('second', null, { sort_key: 'm', created_at: 1 }),
        list('first', null, { sort_key: 'c', created_at: 2 }),
      ],
    });
    expect(childrenOf(g, null).map((f) => f.id)).toEqual(['first', 'second']);
  });

  it('throws for a missing parent', () => {
    expect(() => childrenOf(makeGraph(), 'gone')).toThrow('folder gone not found');
  });
});

describe('isArchivedInTree', () => {
  it.each([
    ['a live row under live folders', false, false, false],
    ['an archived row', false, false, true],
    ['a row whose parent is archived', false, true, false],
    ['a row whose grandparent is archived', true, false, false],
  ])('%s', (_name, top, mid, row) => {
    const g = makeGraph({
      folder: [
        folder('top', null, { archived: top }),
        folder('mid', 'top', { archived: mid }),
        list('row', 'mid', { archived: row }),
      ],
    });
    expect(isArchivedInTree(g, 'row')).toBe(top || mid || row);
  });

  it('is false for a live row whose parent is not visible', () => {
    const g = makeGraph({ folder: [list('row', 'not-here')] });
    expect(isArchivedInTree(g, 'row')).toBe(false);
  });

  it('throws for a missing row', () => {
    expect(() => isArchivedInTree(makeGraph(), 'gone')).toThrow('folder gone not found');
  });
});

describe('a live list under an archived folder', () => {
  const g = makeGraph({
    folder: [folder('old', null, { archived: true }), list('hidden', 'old'), list('live', null)],
  });

  it('is not counted against the list limit', () => {
    expect(countUserLists(g)).toBe(1);
  });

  it('is not listed as a template', () => {
    expect(getAllTemplates(g).map((t) => t.id)).toEqual(['live']);
  });

  it('cannot be exported on its own', () => {
    expect(() => exportToJson(g, { type: 'single-folder', folderId: 'hidden' })).toThrow(
      'Template not found: hidden',
    );
  });
});
