import { describe, expect, it } from 'vitest';
import type { FolderRow } from '@/schema/folder';
import { makeFolderRow } from '@/test/folderRow';
import { makeGraph } from '@/test/rowboat';
import { exportToJson } from './export/exportService';
import { isArchivedInTree, newFolderColumns } from './folderRows';
import { countUserLists } from './subscriptionService';
import { getAllTemplates } from './templateService';

const folder = (id: string, parent_id: string | null, extra: Partial<FolderRow> = {}) =>
  makeFolderRow({ id, name: id, type: 'folder', parent_id, ...extra });
const list = (id: string, parent_id: string | null, extra: Partial<FolderRow> = {}) =>
  makeFolderRow({ id, name: id, parent_id, ...extra });

describe('newFolderColumns', () => {
  it('gives each row its own lists', () => {
    expect(newFolderColumns().items).not.toBe(newFolderColumns().items);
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
