import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { childrenOf } from '@/services/folderRows';
import { makeFolderRow } from '@/test/folderRow';
import { getActiveGraph, makeGraph, setActiveGraph, setTreeControl } from '@/test/rowboat';
import { useCheckListHierarchy } from '../useCheckListHierarchy';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

const CREATED_BY = 'user-1';

function setup() {
  const { result } = renderHook(() => useCheckListHierarchy({ createdBy: CREATED_BY }));
  const add = async (name: string, parentId: string | null = null, type = 'folder') => {
    let id = '';
    await act(async () => {
      id = await result.current.addFolder(name, parentId, type);
    });
    return id;
  };
  const names = (parentId: string | null) =>
    childrenOf(getActiveGraph(), parentId).map((f) => f.name);
  return { result, add, names };
}

describe('useCheckListHierarchy', () => {
  beforeEach(() => {
    setActiveGraph(makeGraph());
    setTreeControl({});
  });

  it('addFolder creates a folder in its own group, without a server request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { result, add } = setup();

    const parent = await add('Home');
    const child = await add('Groceries', parent, 'template-folder');

    const parentRow = result.current.findById(parent);
    const childRow = result.current.findById(child);
    expect(childRow).toMatchObject({
      name: 'Groceries',
      type: 'template-folder',
      parent_id: parent,
      created_by: CREATED_BY,
      archived: false,
      items: [],
      sessions: [],
    });
    expect(childRow?.owner_group_id).not.toBe(parentRow?.owner_group_id);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('stores the lists of a new folder as keyed maps, so item writes merge', async () => {
    const { add } = setup();
    const id = await add('Groceries', null, 'template-folder');
    expect(getActiveGraph().folder(id)?.$data).toMatchObject({ items: {}, sessions: {} });
    expect(Array.isArray(getActiveGraph().folder(id)?.$data.items)).toBe(false);
  });

  it('addFolder rejects for a missing parent', async () => {
    const { result } = setup();
    await expect(result.current.addFolder('Lost', 'gone', 'folder')).rejects.toThrow(/gone/);
  });

  it('renameNode renames the folder', async () => {
    const { result, add } = setup();
    const id = await add('Old Name');
    await act(() => result.current.renameNode(id, 'New Name'));
    expect(result.current.findById(id)?.name).toBe('New Name');
  });

  it('moveNode reparents and sorts last', async () => {
    const { result, add, names } = setup();
    const parentA = await add('A');
    const parentB = await add('B');
    const child = await add('Child', parentA);
    await add('Sibling', parentB);

    await act(() => result.current.moveNode(child, parentB));

    expect(names(parentA)).toEqual([]);
    expect(names(parentB)).toEqual(['Sibling', 'Child']);
  });

  it('moveNode rejects a move below itself', async () => {
    const { result, add } = setup();
    const parent = await add('Parent');
    const child = await add('Child', parent);
    await expect(result.current.moveNode(parent, child)).rejects.toThrow(/cycle/);
  });

  it.each([
    ['first', 'A', ['C', 'A', 'B']],
    ['between', 'B', ['A', 'C', 'B']],
  ])('moveNode puts the last of three siblings %s with before', async (_name, before, expected) => {
    const { result, add, names } = setup();
    const ids: Record<string, string> = {};
    ids.A = await add('A');
    ids.B = await add('B');
    const c = await add('C');

    await act(() => result.current.moveNode(c, null, ids[before]));

    expect(names(null)).toEqual(expected);
  });

  it('moveNode places a folder before a sibling under another parent', async () => {
    const { result, add, names } = setup();
    const parent = await add('Parent');
    await add('A', parent);
    const b = await add('B', parent);
    const moved = await add('Moved');

    await act(() => result.current.moveNode(moved, parent, b));

    expect(names(parent)).toEqual(['A', 'Moved', 'B']);
  });

  it('deleteNode removes the children first', async () => {
    const { result, add } = setup();
    const top = await add('Top');
    const mid = await add('Mid', top);
    const leaf = await add('Leaf', mid);
    const removeSpy = vi.spyOn(getActiveGraph().folder, 'remove');

    await act(() => result.current.deleteNode(top));

    expect(removeSpy.mock.calls.map(([id]) => id)).toEqual([leaf, mid, top]);
  });

  it('archiveNode and unarchiveNode write the row alone', async () => {
    const { result, add } = setup();
    const id = await add('Archivable');
    const child = await add('Child', id);

    await act(() => result.current.archiveNode(id));
    expect(result.current.findById(id)?.archived).toBe(true);
    expect(result.current.findById(child)?.archived).toBe(false);

    await act(() => result.current.unarchiveNode(id));
    expect(result.current.findById(id)?.archived).toBe(false);
  });

  it('getAllTemplateFolders leaves out archived lists and lists under an archived folder', async () => {
    const { result, add } = setup();
    const live = await add('Live', null, 'template-folder');
    const archived = await add('Archived', null, 'template-folder');
    const old = await add('Old');
    await add('Hidden', old, 'template-folder');
    await act(() => result.current.archiveNode(archived));
    await act(() => result.current.archiveNode(old));

    expect(result.current.getAllTemplateFolders().map((f) => f.id)).toEqual([live]);
  });

  it('getAllTemplateFolders includes lists shared with the person', () => {
    setActiveGraph(makeGraph({ folder: [makeFolderRow({ id: 'shared', name: 'Shared' })] }));
    setTreeControl({ sharedTops: ['shared'] });
    const { result } = setup();
    expect(result.current.getAllTemplateFolders().map((f) => f.id)).toEqual(['shared']);
  });

  it('generateUniqueName numbers a taken name among its siblings', async () => {
    const { result, add } = setup();
    const parent = await add('Parent');
    await add('List', parent);
    expect(result.current.generateUniqueName('List', parent)).toBe('List (2)');
    await add('List (2)', parent);
    expect(result.current.generateUniqueName('List', parent)).toBe('List (3)');
    expect(result.current.generateUniqueName('List', null)).toBe('List');
  });
});
