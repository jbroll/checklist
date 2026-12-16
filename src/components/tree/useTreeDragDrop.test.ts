import type { DragEndEvent } from '@dnd-kit/core';
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { makeFolderRow } from '@/test/folderRow';
import { useTreeDragDrop } from './useTreeDragDrop';

const rows = [
  makeFolderRow({ id: 'top', type: 'folder', parent_id: null }),
  makeFolderRow({ id: 'other', type: 'folder', parent_id: null }),
  makeFolderRow({ id: 'nested', parent_id: 'top' }),
  makeFolderRow({ id: 'second', parent_id: 'top' }),
];
const shared = [
  makeFolderRow({ id: 'sharedTop', type: 'folder', parent_id: null }),
  makeFolderRow({ id: 'orphan', parent_id: 'not-visible' }),
  makeFolderRow({ id: 'sharedChild', parent_id: 'sharedTop' }),
];
const OWN = new Set(rows.map((r) => r.id));
const ROOT = { path: '__ROOT_DROP_ZONE__' };
const zone = (data: Record<string, unknown>) => ({ type: 'reorder-zone', ...data });
const onFolder = (folderId: string) => ({ isFolder: true, folderId });

function drop(folderId: string, target: Record<string, unknown>) {
  const moveNode = vi.fn().mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useTreeDragDrop({
      findById: (id) => [...rows, ...shared].find((r) => r.id === id),
      isOwn: (id) => OWN.has(id),
      moveNode,
    }),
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
    ['a folder on a list', 'other', { isFolder: false, folderId: 'nested', refused: false }],
  ])('does not move %s', (_name, id, target) => {
    expect(drop(id, target)).not.toHaveBeenCalled();
  });

  it.each([
    ['another folder', onFolder('other'), 'other'],
    ['the root', ROOT, null],
  ])('moves a nested folder to %s', (_name, target, parentId) => {
    expect(drop('nested', target)).toHaveBeenCalledWith('nested', parentId);
  });

  describe('on a zone between siblings', () => {
    it('reorders within the same parent', () => {
      const target = zone({ beforeItemId: 'nested', parentId: 'top' });
      expect(drop('second', target)).toHaveBeenCalledWith('second', 'top', 'nested');
    });

    it('moves to the end of another parent, with no sibling to go before', () => {
      const target = zone({ afterItemId: 'nested', parentId: 'top' });
      expect(drop('other', target)).toHaveBeenCalledWith('other', 'top', undefined);
    });

    it('moves to the top level before a sibling', () => {
      const target = zone({ beforeItemId: 'other' });
      expect(drop('nested', target)).toHaveBeenCalledWith('nested', null, 'other');
    });

    it.each([
      [
        'on the zone before itself',
        'second',
        zone({ afterItemId: 'nested', beforeItemId: 'second', parentId: 'top' }),
      ],
      [
        'on the zone after itself',
        'nested',
        zone({ afterItemId: 'nested', beforeItemId: 'second', parentId: 'top' }),
      ],
      [
        'on the zone before itself, first',
        'nested',
        zone({ beforeItemId: 'nested', parentId: 'top' }),
      ],
    ])('writes nothing for a drop %s', (_name, id, target) => {
      expect(drop(id, target)).not.toHaveBeenCalled();
    });
  });

  describe.each([
    ['a shared top', 'sharedTop'],
    ['a shared folder whose parent is not visible', 'orphan'],
    ['a folder inside a shared tree', 'sharedChild'],
  ])('dragging %s', (_name, id) => {
    it.each([
      ['the root', ROOT],
      ['a top-level zone', zone({ beforeItemId: 'other' })],
      ['the last top-level zone', zone({ afterItemId: 'other' })],
    ])('does not move it to %s', (_target, target) => {
      expect(drop(id, target)).not.toHaveBeenCalled();
    });
  });

  it('still reorders an own folder at the top level', () => {
    expect(drop('nested', zone({ beforeItemId: 'other' }))).toHaveBeenCalledWith(
      'nested',
      null,
      'other',
    );
  });
});

describe('a drop on a refused target', () => {
  it.each([
    ['a folder', { isFolder: true, folderId: 'other', refused: true }],
    ['the root', { ...ROOT, refused: true }],
    ['a reorder zone', { type: 'reorder-zone', parentId: 'top', refused: true }],
  ])('moves nothing over %s', (_name, target) => {
    expect(drop('nested', target)).not.toHaveBeenCalled();
  });
});
