import { fracKey } from '@jbroll/rowboat-client';
import {
  compareFolders,
  folderOps,
  type RelationalGraph,
  type AppColumns as SdkAppColumns,
} from '@jbroll/rowboat-schema';
import type { FolderRow, RawFolderRow, schema } from '@/schema/folder';
import { coerceBool, parseFolderRow } from '@/schema/folderData';
import { toOrderedMap } from './folderListHandles';

type Graph = RelationalGraph<typeof schema>;
type AppColumns = SdkAppColumns<FolderRow>;

/** Every column of a new folder that neither its creator nor Rowboat chooses, at its default. */
export function newFolderColumns(): Omit<AppColumns, 'type'> {
  return {
    expanded: false,
    items: [],
    sessions: [],
    default_items: {},
    show_zone_headings: false,
    auto_categorize_enabled: false,
    autocomplete_domain: 'none',
  };
}

// The store holds an rb.ordered list as a keyed map, but the row type names its element.
function storedColumns(columns: AppColumns): SdkAppColumns<RawFolderRow> {
  return {
    ...columns,
    items: toOrderedMap(columns.items),
    sessions: toOrderedMap(columns.sessions),
  } as unknown as SdkAppColumns<RawFolderRow>;
}

/** Creates a folder or template, last among its siblings. Resolves to its id. */
export function createFolder(
  g: Graph,
  folder: {
    name: string;
    parentId: string | null;
    author: string;
    type: string;
  } & Partial<AppColumns>,
): Promise<string> {
  const { name, parentId, author, ...app } = folder;
  return folderOps(g, 'folder').create({
    ...storedColumns({ ...newFolderColumns(), ...app }),
    name,
    parentId,
    author,
  });
}

/** For the seed, an account's first folder, whose ids must be the same on every device. */
export async function createFolderWithId(
  g: Graph,
  row: {
    id: string;
    groupId: string;
    name: string;
    author: string;
    type: string;
  } & Partial<AppColumns>,
): Promise<void> {
  const { id, groupId, name, author, ...app } = row;
  const now = Date.now();
  await g.folder.create({
    ...storedColumns({ ...newFolderColumns(), ...app }),
    id,
    owner_group_id: groupId,
    parent_id: null,
    name,
    sort_key: fracKey.between(),
    archived: false,
    created_by: author,
    created_at: now,
    updated_at: now,
  });
}

/**
 * The group of an account's seeded list. The server refuses a second create of a row under another
 * group, so every device must name the same one.
 */
export async function seedGroupId(accountId: string): Promise<string> {
  const text = new TextEncoder().encode(`checklist:seed:${accountId}`);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', text)).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80; // UUID version 8, made from a hash
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export function findById(g: Graph, id: string): FolderRow | undefined {
  const node = g.folder(id);
  return node && parseFolderRow(node.$data);
}

/** The rows under a folder, or at the top level for null, in sibling order. */
export function childrenOf(g: Graph, parentId: string | null): FolderRow[] {
  if (parentId !== null && !g.folder(parentId)) throw new Error(`folder ${parentId} not found`);
  return g.folder
    .all()
    .filter((f) => f.parent_id === parentId)
    .map((f) => parseFolderRow(f.$data))
    .sort(compareFolders);
}

/** Whether the folder or any folder above it is archived. */
export function isArchivedInTree(g: Graph, id: string): boolean {
  const node = g.folder(id);
  if (!node) throw new Error(`folder ${id} not found`);
  return [node, ...node.$closure('parent')].some((n) => coerceBool(n.$data.archived));
}

interface TreeTop extends RawFolderRow {
  children: TreeTop[];
}

/** The lists of Rowboat's folder trees that are neither archived nor under an archived folder. */
export function listsIn(tops: TreeTop[]): FolderRow[] {
  return tops.flatMap((top): FolderRow[] => {
    const { children, ...raw } = top;
    const row = parseFolderRow(raw);
    if (row.archived) return [];
    const below = listsIn(children);
    return row.type === 'template-folder' ? [row, ...below] : below;
  });
}

export function countLists(tops: TreeTop[]): number {
  return listsIn(tops).length;
}
