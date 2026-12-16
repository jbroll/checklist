import type { RelationalGraph } from '@jbroll/rowboat-schema';
import type { FolderRow, schema } from '@/schema/folder';
import { coerceBool } from '@/schema/folderData';

type Graph = RelationalGraph<typeof schema>;

type NewFolderColumns = Omit<
  FolderRow,
  | 'id'
  | 'owner_group_id'
  | 'name'
  | 'type'
  | 'parent_id'
  | 'created_by'
  | 'created_at'
  | 'updated_at'
>;

/** Every column of a new folder that its creator doesn't choose, at its default. */
export function newFolderColumns(): NewFolderColumns {
  return {
    sharing_mode: 'private',
    archived: false,
    expanded: false,
    items: [],
    sessions: [],
    default_items: {},
    show_zone_headings: false,
    auto_categorize_enabled: false,
    autocomplete_domain: 'none',
  };
}

/** Whether the folder or any folder above it is archived. */
export function isArchivedInTree(g: Graph, id: string): boolean {
  const node = g.folder(id);
  if (!node) throw new Error(`folder ${id} not found`);
  return [node, ...node.$closure('parent')].some((n) => coerceBool(n.$data.archived));
}
