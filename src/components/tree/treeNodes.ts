import type { RawFolderRow } from '@/schema/folder';
import { parseFolderRow } from '@/schema/folderData';
import type { TreeNode } from './treeTypes';

interface TreeTop extends RawFolderRow {
  children: TreeTop[];
  lost: boolean;
}

/** Rowboat's folder trees as display nodes, hiding archived folders and all below them unless asked. */
export function toTreeNodes(
  tops: TreeTop[],
  showArchived: boolean,
  level = 0,
  underArchived = false,
): TreeNode[] {
  return tops.flatMap((top) => {
    const { children, lost, ...raw } = top;
    const folder = parseFolderRow(raw);
    if (folder.archived && !showArchived) return [];
    const archivedInTree = underArchived || folder.archived;
    return [
      {
        folder,
        children: toTreeNodes(children, showArchived, level + 1, archivedInTree),
        level,
        archivedInTree,
        lost,
      },
    ];
  });
}
