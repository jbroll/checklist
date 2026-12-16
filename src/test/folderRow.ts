import type { FolderRow } from '@/schema/folder';
import { newFolderColumns } from '@/services/folderRows';

/** A complete folder row: a top-level list owned by `user-1`, unless overridden. */
export function makeFolderRow(row: Partial<FolderRow> & { id: string; name: string }): FolderRow {
  return {
    ...newFolderColumns(),
    owner_group_id: 'group-1',
    type: 'template-folder',
    parent_id: null,
    sort_key: 'V',
    archived: false,
    created_by: 'user-1',
    created_at: 0,
    updated_at: 0,
    ...row,
  };
}
