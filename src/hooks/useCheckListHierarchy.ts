/**
 * useCheckListHierarchy - CheckList folder hierarchy hook: Rowboat's `folderOps` bound to the
 * graph, plus reactive reads of the folder table.
 */
import { folderOps } from '@jbroll/rowboat-schema';
import { useCallback, useMemo } from 'react';
import { useRowboat, useSelect } from '@/rowboat';
import type { FolderRow } from '@/schema/folder';
import { parseFolderRow } from '@/schema/folderData';
import {
  createFolder,
  childrenOf as readChildrenOf,
  findById as readFolder,
} from '@/services/folderRows';

export interface UseCheckListHierarchyOptions {
  /** Whether to include archived folders in `folders`. */
  showArchived?: boolean;
  /** Who new folders are attributed to (`created_by`). */
  createdBy: string;
}

export interface UseCheckListHierarchyResult {
  /** Top-level folders, filtered per `showArchived`. */
  folders: FolderRow[];
  /** Top-level folders, including archived. */
  allFolders: FolderRow[];
  /** Resolves to the new folder's id. */
  addFolder: (name: string, parentId: string | null, type: string) => Promise<string>;
  renameNode: (id: string, name: string) => Promise<void>;
  /** Writes this row alone: what is under it is hidden with it. */
  archiveNode: (id: string) => Promise<void>;
  unarchiveNode: (id: string) => Promise<void>;
  deleteNode: (id: string) => Promise<void>;
  /** Puts the folder last among its new siblings. */
  moveNode: (id: string, newParentId: string | null) => Promise<void>;
  /** `index` counts the new siblings without the moved folder, archived ones included. */
  moveNodeToIndex: (id: string, newParentId: string | null, index: number) => Promise<void>;
  generateUniqueName: (baseName: string, parentId: string | null) => string;
  findById: (id: string) => FolderRow | undefined;
  childrenOf: (parentId: string | null) => FolderRow[];
  getAllTemplateFolders: () => FolderRow[];
}

export function useCheckListHierarchy(
  options: UseCheckListHierarchyOptions,
): UseCheckListHierarchyResult {
  const { showArchived = false, createdBy } = options;
  const g = useRowboat();
  const ops = useMemo(() => folderOps(g, 'folder'), [g]);

  const allFolders = useSelect(() => readChildrenOf(g, null), arraysEqualById);
  const folders = useMemo(
    () => (showArchived ? allFolders : allFolders.filter((f) => !f.archived)),
    [allFolders, showArchived],
  );

  const templateFolders = useSelect(
    () =>
      g.folder
        .all()
        .map((n) => parseFolderRow(n.$data))
        .filter((row) => row.type === 'template-folder'),
    arraysEqualById,
  );

  const addFolder = useCallback(
    (name: string, parentId: string | null, type: string) =>
      createFolder(g, { name, parentId, type, author: createdBy }),
    [g, createdBy],
  );

  const renameNode = ops.rename;
  const archiveNode = useCallback((id: string) => ops.setArchived(id, true), [ops]);
  const unarchiveNode = useCallback((id: string) => ops.setArchived(id, false), [ops]);
  const deleteNode = ops.remove;
  const moveNode = useCallback(
    (id: string, newParentId: string | null) => ops.move(id, newParentId),
    [ops],
  );

  const moveNodeToIndex = useCallback(
    (id: string, newParentId: string | null, index: number) => {
      const siblings = readChildrenOf(g, newParentId).filter((f) => f.id !== id);
      return ops.move(id, newParentId, siblings[index]?.id);
    },
    [g, ops],
  );

  const generateUniqueName = useCallback(
    (baseName: string, parentId: string | null) => ops.uniqueName(parentId, baseName),
    [ops],
  );

  const findById = useCallback((id: string) => readFolder(g, id), [g]);
  const childrenOf = useCallback((parentId: string | null) => readChildrenOf(g, parentId), [g]);

  const getAllTemplateFolders = useCallback(() => templateFolders, [templateFolders]);
  return {
    folders,
    allFolders,
    addFolder,
    renameNode,
    archiveNode,
    unarchiveNode,
    deleteNode,
    moveNode,
    moveNodeToIndex,
    generateUniqueName,
    findById,
    childrenOf,
    getAllTemplateFolders,
  };
}

/**
 * Shared `useSelect` equality check for `FolderRow[]` snapshots. Also used directly by
 * `TreeView` (which reads the whole table, not just top-level folders) — every `useSelect`
 * selector that maps/filters into a new array MUST pass an `isEqual`, or
 * `useSyncExternalStore`'s default `Object.is` never matches a freshly-mapped array and the
 * render loops forever (`getSnapshot should be cached`).
 *
 * Compares ALL columns, not just `id` + `updated_at`: `updated_at` is stamped with
 * `Date.now()`, so a create and an immediately-following edit can share a millisecond and
 * thus an `updated_at`. Keying only on `updated_at` then reports the snapshot as unchanged
 * and the mutated row (renamed, archived, moved) never reaches the UI. A full field compare
 * still returns `true` for an unchanged snapshot, so the loop-prevention guarantee holds.
 */
export function arraysEqualById(a: FolderRow[], b: FolderRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.owner_group_id !== y.owner_group_id ||
      x.name !== y.name ||
      x.type !== y.type ||
      x.parent_id !== y.parent_id ||
      x.sort_key !== y.sort_key ||
      x.archived !== y.archived ||
      x.expanded !== y.expanded ||
      x.created_by !== y.created_by ||
      x.created_at !== y.created_at ||
      x.updated_at !== y.updated_at
    ) {
      return false;
    }
  }
  return true;
}

/** Predicate helpers kept for parity with the earlier hook's module exports. */
export function isTemplateFolder(folder: { type: string }): boolean {
  return folder.type === 'template-folder';
}

export function isOrganizationalFolder(folder: FolderRow): boolean {
  return folder.type === 'folder';
}

export class ItemLimitExceededError extends Error {
  readonly maxItems: number;
  constructor(maxItems: number, message = `List limit of ${maxItems} reached`) {
    super(message);
    this.name = 'ItemLimitExceededError';
    this.maxItems = maxItems;
  }
}
