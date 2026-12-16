import { useRowboat, useSelect } from '@/rowboat';
import type { FolderRow } from '@/schema/folder';
import { parseFolderRow } from '@/schema/folderData';

const sameRow = (a: FolderRow | undefined, b: FolderRow | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

/** A folder row that follows the graph, so edits to its items and sessions re-render the caller. */
export function useFolder(id: string | null): FolderRow | undefined {
  const g = useRowboat();
  return useSelect(() => {
    const node = id === null ? undefined : g.folder(id);
    return node && parseFolderRow(node.$data);
  }, sameRow);
}
