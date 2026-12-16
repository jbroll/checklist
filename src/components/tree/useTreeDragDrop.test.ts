import type { DragEndEvent } from '@dnd-kit/core';
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { makeFolderRow } from '@/test/folderRow';
import { useTreeDragDrop } from './useTreeDragDrop';

const rows = [
  makeFolderRow({ id: 'top', type: 'folder', parent_id: null }),
  makeFolderRow({ id: 'other', type: 'folder', parent_id: null }),
  makeFolderRow({ id: 'nested', parent_id: 'top' }),
];
const ROOT = { path: '__ROOT_DROP_ZONE__' };
const onFolder = (folderId: string) => ({ isFolder: true, folderId });

function drop(folderId: string, target: Record<string, unknown>) {
  const moveNode = vi.fn().mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useTreeDragDrop({ findById: (id) => rows.find((r) => r.id === id), moveNode }),
  );
  result.current.handleDragEnd({
    active: { data: { current: { folderId } } },
    over: { data: { current: target } },
  } as unknown as DragEndEvent);
  return moveNode;
}

describe('useTreeDragDrop', () => {
  it.each([
    ['a nested folder on its own parent', 'nested', onFolder('top')],
    ['a top-level folder on the root', 'top', ROOT],
  ])('does not move %s', (_name, id, target) => {
    expect(drop(id, target)).not.toHaveBeenCalled();
  });

  it.each([
    ['another folder', onFolder('other'), 'other'],
    ['the root', ROOT, null],
  ])('moves a nested folder to %s', (_name, target, parentId) => {
    expect(drop('nested', target)).toHaveBeenCalledWith('nested', parentId);
  });
});
