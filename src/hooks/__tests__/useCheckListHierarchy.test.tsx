import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getActiveGraph, makeGraph, setActiveGraph } from '@/test/rowboat';
import { useCheckListHierarchy } from '../useCheckListHierarchy';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

const CREATED_BY = 'user-1';

function setup() {
  const { result, rerender } = renderHook(
    ({ showArchived }: { showArchived: boolean }) =>
      useCheckListHierarchy({ createdBy: CREATED_BY, showArchived }),
    { initialProps: { showArchived: false } },
  );
  const add = async (name: string, parentId: string | null = null, type = 'folder') => {
    let id = '';
    await act(async () => {
      id = await result.current.addFolder(name, parentId, type);
    });
    return id;
  };
  const names = (parentId: string | null) => result.current.childrenOf(parentId).map((f) => f.name);
  return { result, rerender, add, names };
}

describe('useCheckListHierarchy', () => {
  beforeEach(() => {
    setActiveGraph(makeGraph());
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
    expect(result.current.folders.map((f) => f.id)).toEqual([parent]);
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

  it('renameNode reflects in folders', async () => {
    const { result, add } = setup();
    const id = await add('Old Name');
    await act(() => result.current.renameNode(id, 'New Name'));
    expect(result.current.folders.map((f) => f.name)).toEqual(['New Name']);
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
    [0, ['C', 'A', 'B']],
    [1, ['A', 'C', 'B']],
    [2, ['A', 'B', 'C']],
  ])('moveNodeToIndex puts the last of three siblings at %i', async (index, expected) => {
    const { result, add, names } = setup();
    await add('A');
    await add('B');
    const c = await add('C');

    await act(() => result.current.moveNodeToIndex(c, null, index));

    expect(names(null)).toEqual(expected);
    expect(result.current.folders.map((f) => f.name)).toEqual(expected);
  });

  it('moveNodeToIndex places a folder before a sibling under another parent', async () => {
    const { result, add, names } = setup();
    const parent = await add('Parent');
    await add('A', parent);
    await add('B', parent);
    const moved = await add('Moved');

    await act(() => result.current.moveNodeToIndex(moved, parent, 1));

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
    expect(result.current.folders).toEqual([]);
  });

  it('archiveNode and unarchiveNode write the row alone, and folders honors showArchived', async () => {
    const { result, rerender, add } = setup();
    const id = await add('Archivable');
    const child = await add('Child', id);

    await act(() => result.current.archiveNode(id));

    expect(result.current.findById(id)?.archived).toBe(true);
    expect(result.current.findById(child)?.archived).toBe(false);
    expect(result.current.folders).toEqual([]);

    rerender({ showArchived: true });
    expect(result.current.folders.map((f) => f.id)).toEqual([id]);

    await act(() => result.current.unarchiveNode(id));
    expect(result.current.findById(id)?.archived).toBe(false);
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

  it('folders reflects a mutation that lands in the same millisecond as create', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    try {
      const { result, add } = setup();
      const id = await add('Same MS');
      await act(() => result.current.archiveNode(id));
      expect(result.current.folders).toEqual([]);
    } finally {
      nowSpy.mockRestore();
    }
  });
});
