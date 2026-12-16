import { describe, expect, it } from 'vitest';
import type { FolderRow } from '@/schema/folder';
import { makeFolderRow } from '@/test/folderRow';
import { toTreeNodes } from './treeNodes';

type Raw = FolderRow & { children: Raw[]; lost: boolean };
const node = (
  row: Partial<FolderRow> & { id: string },
  children: Raw[] = [],
  lost = false,
): Raw => ({
  ...makeFolderRow({ name: row.id, ...row }),
  children,
  lost,
});

describe('toTreeNodes', () => {
  it('keeps the order it is given and numbers the levels', () => {
    const tops = [node({ id: 'b' }, [node({ id: 'b1' })]), node({ id: 'a' })];
    const nodes = toTreeNodes(tops, true);
    expect(nodes.map((n) => [n.folder.id, n.level])).toEqual([
      ['b', 0],
      ['a', 0],
    ]);
    expect(nodes[0].children.map((n) => [n.folder.id, n.level])).toEqual([['b1', 1]]);
  });

  it('hides an archived folder and all below it until archived rows are shown', () => {
    const tops = [
      node({ id: 'old', type: 'folder', archived: true }, [node({ id: 'hidden' })]),
      node({ id: 'live' }),
    ];
    expect(toTreeNodes(tops, false).map((n) => n.folder.id)).toEqual(['live']);
    const shown = toTreeNodes(tops, true);
    expect(shown[0].children.map((n) => n.folder.id)).toEqual(['hidden']);
  });

  it('marks what is under an archived folder as archived in the tree', () => {
    const [old] = toTreeNodes(
      [node({ id: 'old', type: 'folder', archived: true }, [node({ id: 'under' })])],
      true,
    );
    expect(old.archivedInTree).toBe(true);
    expect(old.children[0].archivedInTree).toBe(true);
  });

  it('does not mark a live list', () => {
    expect(toTreeNodes([node({ id: 'live' })], false)[0].archivedInTree).toBe(false);
  });

  it('shows a lost row without its tree fields', () => {
    const [lost] = toTreeNodes([node({ id: 'gone' }, [], true)], false);
    expect(lost.folder.id).toBe('gone');
    expect(lost.folder).not.toHaveProperty('children');
  });
});
