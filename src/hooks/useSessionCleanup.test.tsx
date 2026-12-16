import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFolderRow } from '@/test/folderRow';
import { makeGraph, setActiveGraph, setTreeControl } from '@/test/rowboat';
import { useSessionCleanup } from './useSessionCleanup';

const { runCleanupIfNeeded, author } = vi.hoisted(() => ({
  runCleanupIfNeeded: vi.fn(),
  author: { current: 'user-1' as string | null },
}));

vi.mock('@/services/sessionCleanupService', () => ({ runCleanupIfNeeded }));
vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return { ...rowboatMock(), usePort: () => ({ author: author.current }) };
});

const list = (id: string) => makeFolderRow({ id, name: id });

describe('useSessionCleanup', () => {
  beforeEach(() => {
    runCleanupIfNeeded.mockClear();
    author.current = 'user-1';
    setTreeControl({ sharedTops: ['shared'] });
    setActiveGraph(makeGraph({ folder: [list('mine'), list('shared')] }));
  });

  it('starts cleanup with the ids of the own lists only', () => {
    renderHook(() => useSessionCleanup());
    expect(runCleanupIfNeeded).toHaveBeenCalledTimes(1);
    expect(runCleanupIfNeeded.mock.calls[0][1]).toEqual(new Set(['mine']));
  });

  it('starts nothing while the tree is not ready', () => {
    setTreeControl({ ready: false });
    renderHook(() => useSessionCleanup());
    expect(runCleanupIfNeeded).not.toHaveBeenCalled();
  });

  it('starts nothing when signed out', () => {
    author.current = null;
    renderHook(() => useSessionCleanup());
    expect(runCleanupIfNeeded).not.toHaveBeenCalled();
  });

  it('starts once, not on each change of the tree', () => {
    const { rerender } = renderHook(() => useSessionCleanup());
    setActiveGraph(makeGraph({ folder: [list('mine'), list('other')] }));
    rerender();
    expect(runCleanupIfNeeded).toHaveBeenCalledTimes(1);
  });
});
