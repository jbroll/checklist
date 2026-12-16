import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession } from '@/services/sessionService';
import { makeFolderRow } from '@/test/folderRow';
import { makeGraph, setActiveGraph, setTreeControl } from '@/test/rowboat';
import { useFolder } from './useFolder';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

describe('useFolder', () => {
  const graph = makeGraph({ folder: [makeFolderRow({ id: 't', name: 'List' })] });

  beforeEach(() => {
    setActiveGraph(graph);
    setTreeControl({ frozen: true });
  });

  it('follows the graph when the folder tree does not re-render', async () => {
    const { result } = renderHook(() => useFolder('t'));
    expect(result.current?.sessions).toHaveLength(0);
    await act(() => createSession(graph, 't'));
    expect(result.current?.sessions).toHaveLength(1);
  });

  it('is undefined for no id and for a missing folder', () => {
    expect(renderHook(() => useFolder(null)).result.current).toBeUndefined();
    expect(renderHook(() => useFolder('gone')).result.current).toBeUndefined();
  });
});
