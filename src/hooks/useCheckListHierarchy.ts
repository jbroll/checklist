/**
 * useCheckListHierarchy - CheckList folder hierarchy hook: Rowboat's `folderOps` bound to the
 * graph, plus reactive reads of the folder table.
 */
import { folderOps } from '@jbroll/rowboat-schema';
import { useCallback, useMemo } from 'react';
import { useFolderTree, useRowboat } from '@/rowboat';
import type { FolderRow } from '@/schema/folder';
import { createFolder, listsIn, findById as readFolder } from '@/services/folderRows';

export interface UseCheckListHierarchyOptions {
  /** Who new folders are attributed to (`created_by`). */
  createdBy: string;
}

export interface UseCheckListHierarchyResult {
  /** Resolves to the new folder's id. */
  addFolder: (name: string, parentId: string | null, type: string) => Promise<string>;
  renameNode: (id: string, name: string) => Promise<void>;
  /** Writes this row alone: what is under it is hidden with it. */
  archiveNode: (id: string) => Promise<void>;
  unarchiveNode: (id: string) => Promise<void>;
  deleteNode: (id: string) => Promise<void>;
  /** Puts the folder before the sibling `before`, or last among its new siblings without one. */
  moveNode: (id: string, newParentId: string | null, before?: string) => Promise<void>;
  generateUniqueName: (baseName: string, parentId: string | null) => string;
  findById: (id: string) => FolderRow | undefined;
  /** The lists, own and shared, that are neither archived nor under an archived folder. */
  getAllTemplateFolders: () => FolderRow[];
}

export function useCheckListHierarchy(
  options: UseCheckListHierarchyOptions,
): UseCheckListHierarchyResult {
  const { createdBy } = options;
  const g = useRowboat();
  const ops = useMemo(() => folderOps(g, 'folder'), [g]);

  const { mine, shared } = useFolderTree('folder');
  const templateFolders = useMemo(() => listsIn([...mine, ...shared]), [mine, shared]);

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
    (id: string, newParentId: string | null, before?: string) => ops.move(id, newParentId, before),
    [ops],
  );

  const generateUniqueName = useCallback(
    (baseName: string, parentId: string | null) => ops.uniqueName(parentId, baseName),
    [ops],
  );

  const findById = useCallback((id: string) => readFolder(g, id), [g]);

  const getAllTemplateFolders = useCallback(() => templateFolders, [templateFolders]);
  return {
    addFolder,
    renameNode,
    archiveNode,
    unarchiveNode,
    deleteNode,
    moveNode,
    generateUniqueName,
    findById,
    getAllTemplateFolders,
  };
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
