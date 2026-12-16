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

type Branch = { id: string; children: Branch[] };

const MINE = 'mine';

/**
 * Which tree each folder is in. All of the person's own are one tree. Two shown shared tops may be
 * two accounts', so each is its own.
 */
export function treeKeys(mine: Branch[], shared: Branch[]): Map<string, string> {
  const keys = new Map<string, string>();
  const walk = (branch: Branch, key: string) => {
    keys.set(branch.id, key);
    for (const child of branch.children) walk(child, key);
  };
  for (const top of mine) walk(top, MINE);
  for (const top of shared) walk(top, top.id);
  return keys;
}

/** The server refuses a move into another account's tree, and the top level is the owner's. */
export function canDropOn(
  keys: Map<string, string>,
  draggedId: string,
  destId: string | null,
): boolean {
  const dragged = keys.get(draggedId);
  return destId === null ? dragged === MINE : dragged === keys.get(destId);
}
