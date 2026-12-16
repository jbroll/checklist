import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFolderRow } from '@/test/folderRow';
import { makeGraph, setActiveGraph, setTreeControl } from '@/test/rowboat';
import { useOwnListCount } from './useOwnListCount';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

const list = (id: string, extra = {}) => makeFolderRow({ id, name: id, ...extra });

describe('useOwnListCount', () => {
  beforeEach(() => {
    setTreeControl({});
    setActiveGraph(
      makeGraph({
        folder: [
          list('mine'),
          list('shared'),
          makeFolderRow({ id: 'old', name: 'old', type: 'folder', archived: true }),
          list('under', { parent_id: 'old' }),
          list('archived', { archived: true }),
        ],
      }),
    );
  });

  it('counts the lists of the own tree that are not archived or under an archived folder', () => {
    setTreeControl({ sharedTops: ['shared'] });
    const { result } = renderHook(() => useOwnListCount());
    expect(result.current).toBe(1);
  });

  it('is null until the tree is ready, not 0', () => {
    setTreeControl({ ready: false });
    const { result } = renderHook(() => useOwnListCount());
    expect(result.current).toBeNull();
  });
});
