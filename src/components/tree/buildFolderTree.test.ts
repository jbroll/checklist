import { describe, expect, it } from 'vitest';
import { makeFolderRow } from '@/test/folderRow';
import { buildFolderTree } from './buildFolderTree';

describe('buildFolderTree', () => {
  it('orders siblings by sort_key, not by creation', () => {
    const tree = buildFolderTree(
      [
        makeFolderRow({ id: 'b', name: 'b', sort_key: 'm', created_at: 1 }),
        makeFolderRow({ id: 'a', name: 'a', sort_key: 'c', created_at: 2 }),
      ],
      false,
    );
    expect(tree.map((n) => n.folder.id)).toEqual(['a', 'b']);
  });

  it('hides what is under an archived folder until archived rows are shown', () => {
    const rows = [
      makeFolderRow({ id: 'old', name: 'old', type: 'folder', archived: true }),
      makeFolderRow({ id: 'list', name: 'list', parent_id: 'old' }),
    ];
    expect(buildFolderTree(rows, false)).toEqual([]);
    expect(buildFolderTree(rows, true)[0].children.map((n) => n.folder.id)).toEqual(['list']);
  });
});
