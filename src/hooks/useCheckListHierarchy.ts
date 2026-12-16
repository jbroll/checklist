/**
 * useCheckListHierarchy - CheckList folder hierarchy hook, on the rowboat graph.
 *
 * Thin React wrapper around `src/services/folderOps.ts` (the headless, unit-tested
 * operations) — this file only adds the reactive subscription (`useRowboat`/`useSelect`)
 * and id generation.
 *
 * Group minting (owner_group_id for a new folder) is NOT this hook's job — it is injected
 * via `mintGroup` so this file never talks to a server. Calling `addFolder` without a
 * `mintGroup` configured is a hard error (NO FALLBACKS — there is no silent local-only
 * group).
 */
import { useCallback, useMemo } from 'react';
import { useRowboat, useSelect } from '@/rowboat';
import type { FolderRow } from '@/schema/folder';
import { parseFolderRow } from '@/schema/folderData';
import {
  childrenOf,
  addFolder as opAddFolder,
  deleteNode as opDeleteNode,
  findById as opFindById,
  generateUniqueName as opGenerateUniqueName,
  moveNode as opMoveNode,
  renameNode as opRenameNode,
  setArchived,
  topLevelFolders,
} from '@/services/folderOps';

export interface UseCheckListHierarchyOptions {
  /** Whether to include archived folders in `folders`. */
  showArchived?: boolean;
  /** Who new folders are attributed to (`created_by`). */
  createdBy: string;
  /**
   * Mints a fresh owner_group_id for a new folder, given its parent's group id (or
   * `undefined` for a top-level folder). Wired to the backend folder-group route in a
   * later task. Required to call `addFolder` — omitting it is a hard error, not a
   * silent local-only group (NO FALLBACKS).
   */
  mintGroup?: (requestKey: string, parentGroupId?: string) => Promise<string>;
}

export interface UseCheckListHierarchyResult {
  /** Top-level folders, filtered per `showArchived`. */
  folders: FolderRow[];
  /** Top-level folders, including archived. */
  allFolders: FolderRow[];
  addFolder: (name: string, parentId: string | null, type: string) => Promise<FolderRow>;
  renameNode: (id: string, name: string) => Promise<void>;
  archiveNode: (id: string) => Promise<void>;
  unarchiveNode: (id: string) => Promise<void>;
  deleteNode: (id: string) => Promise<void>;
  moveNode: (id: string, newParentId: string | null) => Promise<void>;
  /**
   * The rowboat `Folder` table has no sibling-ordering column yet, so this reparents
   * exactly like `moveNode` and ignores `index` — sibling order is not modeled in this
   * slice. Kept as a separate name so call sites don't need to change yet.
   */
  moveNodeToIndex: (id: string, newParentId: string | null, index: number) => Promise<void>;
  generateUniqueName: (baseName: string, parentId: string | null) => string;
  findById: (id: string) => FolderRow | undefined;
  childrenOf: (parentId: string | null) => FolderRow[];
  getAllTemplateFolders: () => FolderRow[];
}

export function useCheckListHierarchy(
  options: UseCheckListHierarchyOptions,
): UseCheckListHierarchyResult {
  const { showArchived = false, createdBy, mintGroup } = options;
  const g = useRowboat();

  const allFolders = useSelect(() => topLevelFolders(g), arraysEqualById);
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
    async (name: string, parentId: string | null, type: string): Promise<FolderRow> => {
      if (!mintGroup) {
        throw new Error('useCheckListHierarchy.addFolder: no mintGroup configured');
      }
      const parentGroupId = parentId ? opFindById(g, parentId)?.owner_group_id : undefined;
      const id = crypto.randomUUID();
      const ownerGroupId = await mintGroup(`folder:${id}`, parentGroupId);
      return opAddFolder(g, {
        id,
        name,
        parentId,
        type,
        ownerGroupId,
        createdBy,
        now: Date.now(),
      });
    },
    [g, mintGroup, createdBy],
  );

  const renameNode = useCallback(
    (id: string, name: string) => opRenameNode(g, id, name, Date.now()),
    [g],
  );

  const archiveNode = useCallback((id: string) => setArchived(g, id, true, Date.now()), [g]);
  const unarchiveNode = useCallback((id: string) => setArchived(g, id, false, Date.now()), [g]);

  const deleteNode = useCallback((id: string) => opDeleteNode(g, id), [g]);

  const moveNode = useCallback(
    (id: string, newParentId: string | null) => opMoveNode(g, id, newParentId, Date.now()),
    [g],
  );

  const moveNodeToIndex = useCallback(
    (id: string, newParentId: string | null, _index: number) =>
      opMoveNode(g, id, newParentId, Date.now()),
    [g],
  );

  const generateUniqueName = useCallback(
    (baseName: string, parentId: string | null) => opGenerateUniqueName(g, baseName, parentId),
    [g],
  );

  const findById = useCallback((id: string) => opFindById(g, id), [g]);
  const childrenOfCb = useCallback((parentId: string | null) => childrenOf(g, parentId), [g]);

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
    childrenOf: childrenOfCb,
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
      x.sharing_mode !== y.sharing_mode ||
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
