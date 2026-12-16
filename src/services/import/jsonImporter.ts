/**
 * JSON import functionality
 *
 * Imports a full/partial backup from JSON format. Supports v2.0 (flat template-folder list)
 * and v2.1 (folder tree with identity + settings + notes + user_settings). v2.1 `ExportedData.
 * folders` carries `id`/`parentId`/`archived`/`type` so import rebuilds the tree: every folder gets
 * a new id and group, because rowboat never reuses a deleted row's id and refuses another
 * account's. parent_id links resolve through the id map, and name conflicts are resolved per
 * parent. Exported item ids are always remapped (sessions and `default_items` references follow
 * through the id map); exported session ids are reused when free, remapped only on conflict.
 */

import type { RelationalGraph } from '@jbroll/rowboat-schema';
import { generateId } from '../../lib/utils';
import type { ItemState, SessionData, schema, TemplateItem } from '../../schema/folder';
import { parseUserSettingsRow } from '../../schema/userSettingsData';
import { createChildPath } from '../../utils/pathUtils';
import type {
  ExportedData,
  ExportedFolder,
  ExportedSession,
  ExportedTemplateItem,
  ExportedUserSettings,
} from '../export/types';
import { childrenOf, createFolder, findById, newFolderColumns } from '../folderRows';
import { ensureUserSettings } from '../subscriptionService';
import { type BaseImportResult, type ItemToImport, importItems } from './baseImporter';
import type { ImportResult } from './types';
import { validateJsonData } from './validators';

type Graph = RelationalGraph<typeof schema>;

export interface JsonImportContext {
  /** Who newly-created folders are attributed to (`created_by`). */
  createdBy: string;
  /** Optional parent — new template folders are created under it (root if omitted). */
  parentId?: string | null;
}

/** Import JSON data (a full/partial backup) into the graph. */
export async function importJson(
  g: Graph,
  jsonString: string,
  ctx: JsonImportContext,
): Promise<ImportResult> {
  let data: unknown;
  try {
    data = JSON.parse(jsonString);
  } catch (error) {
    return {
      success: false,
      errors: [`Invalid JSON: ${error instanceof Error ? error.message : 'Unknown error'}`],
      warnings: [],
      stats: {},
    };
  }

  const validation = validateJsonData(g, data);
  if (!validation.isValid) {
    return {
      success: false,
      errors: validation.errors,
      warnings: validation.warnings,
      stats: {},
    };
  }

  const exportData = data as ExportedData;
  // Exported id -> new row id. Kept in-memory: on the real IndexedDB graph a freshly created row is
  // not immediately readable, so parents created within this import resolve through this map, never
  // through graph read-backs.
  const folderIdMap = new Map<string, string>();
  const result = await importFolders(g, exportData, ctx, folderIdMap);
  try {
    await importUserSettings(g, exportData.userSettings, ctx, folderIdMap);
  } catch (error) {
    result.warnings.push(
      `Failed to restore user settings: ${error instanceof Error ? error.message : 'Unknown error'}`,
    );
  }

  return {
    ...result,
    warnings: [...validation.warnings, ...result.warnings],
  };
}

/**
 * Import items from JSON into an existing template.
 *
 * Accepts multiple JSON formats:
 * - ExportedData (full export) - extracts items from all folders
 * - ExportedFolder (single folder) - extracts items directly
 * - ExportedTemplateItem[] (items array) - uses items directly
 */
export async function importItemsFromJson(
  g: Graph,
  templateId: string,
  jsonString: string,
): Promise<BaseImportResult> {
  let data: unknown;
  try {
    data = JSON.parse(jsonString);
  } catch (error) {
    return {
      imported: 0,
      skipped: 0,
      errors: [`Invalid JSON: ${error instanceof Error ? error.message : 'Unknown error'}`],
      duplicates: [],
    };
  }

  const exportedItems = extractItemsFromJson(data);
  if (!exportedItems) {
    return {
      imported: 0,
      skipped: 0,
      errors: ['JSON does not contain recognizable item data'],
      duplicates: [],
    };
  }

  if (exportedItems.length === 0) {
    return {
      imported: 0,
      skipped: 0,
      errors: ['No items found in JSON'],
      duplicates: [],
    };
  }

  const itemsToImport = flattenExportedItemsToImport(exportedItems, undefined);
  return importItems(g, templateId, itemsToImport);
}

function extractItemsFromJson(data: unknown): ExportedTemplateItem[] | null {
  if (!data || typeof data !== 'object') {
    return null;
  }

  if ('folders' in data && Array.isArray((data as ExportedData).folders)) {
    const exportData = data as ExportedData;
    const allItems: ExportedTemplateItem[] = [];
    for (const folder of exportData.folders) {
      if (folder.items && Array.isArray(folder.items)) {
        allItems.push(...folder.items);
      }
    }
    return allItems;
  }

  if ('name' in data && 'items' in data && Array.isArray((data as ExportedFolder).items)) {
    return (data as ExportedFolder).items || [];
  }

  if (Array.isArray(data)) {
    const isValidItemArray = data.every(
      (item) => item && typeof item === 'object' && 'name' in item && typeof item.name === 'string',
    );
    if (isValidItemArray) {
      return data as ExportedTemplateItem[];
    }
  }

  return null;
}

function flattenExportedItemsToImport(
  exportedItems: ExportedTemplateItem[],
  parentPath: string | undefined,
): ItemToImport[] {
  const items: ItemToImport[] = [];

  for (const exportedItem of exportedItems) {
    const itemPath = createChildPath(parentPath, exportedItem.name);

    items.push({
      name: exportedItem.name,
      path: itemPath,
      type: exportedItem.type || 'item',
      defaultQuantity: exportedItem.defaultQuantity || '',
      ...(exportedItem.notes ? { notes: exportedItem.notes } : {}),
    });

    if (exportedItem.children && exportedItem.children.length > 0) {
      items.push(...flattenExportedItemsToImport(exportedItem.children, itemPath));
    }
  }

  return items;
}

/**
 * Order exported folders parent-first so each folder's parent (when present in the export) is
 * created before it. Folders whose parent is absent are treated as roots; leftover folders
 * (malformed parent cycles) are appended as roots so the import can't stall.
 */
function orderFoldersForImport(folders: ExportedFolder[]): ExportedFolder[] {
  const childrenByParent = new Map<string | null, ExportedFolder[]>();
  for (const folder of folders) {
    const parent = typeof folder.parentId === 'string' ? folder.parentId : null;
    const bucket = childrenByParent.get(parent);
    if (bucket) {
      bucket.push(folder);
    } else {
      childrenByParent.set(parent, [folder]);
    }
  }

  const out: ExportedFolder[] = [];
  const queued = new Set<ExportedFolder>();
  const visit = (folder: ExportedFolder): void => {
    if (queued.has(folder)) return;
    queued.add(folder);
    out.push(folder);
    for (const child of childrenByParent.get(folder.id ?? '') ?? []) {
      visit(child);
    }
  };
  for (const root of childrenByParent.get(null) ?? []) {
    visit(root);
  }
  for (const folder of folders) {
    if (!queued.has(folder)) visit(folder);
  }
  return out;
}

/** Existing sibling names for `parentId`, seeded lazily and cached per import. */
function siblingNamesFor(
  g: Graph,
  parentId: string | null,
  cache: Map<string | null, Set<string>>,
): Set<string> {
  const cached = cache.get(parentId);
  if (cached) return cached;
  // An import-created parent may not be readable back yet on the real IndexedDB graph. It has no
  // other children, and the set tracks those this import creates.
  const readable = parentId === null || findById(g, parentId) !== undefined;
  const names = new Set(readable ? childrenOf(g, parentId).map((f) => f.name) : []);
  cache.set(parentId, names);
  return names;
}

async function importFolders(
  g: Graph,
  data: ExportedData,
  ctx: JsonImportContext,
  folderIdMap: Map<string, string>,
): Promise<ImportResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const folderIds: string[] = [];
  let foldersCreated = 0;
  let itemsAdded = 0;
  let sessionsCreated = 0;

  const siblingNames = new Map<string | null, Set<string>>();

  for (const exportedFolder of orderFoldersForImport(data.folders)) {
    try {
      const exportedId = exportedFolder.id;
      const exportedParentId = exportedFolder.parentId;
      // A parent created earlier in this import resolves through the id map; an exported parent
      // that already exists in the graph is honored as-is; anything else falls back to ctx.parentId.
      const parentId =
        typeof exportedParentId === 'string'
          ? (folderIdMap.get(exportedParentId) ??
            (findById(g, exportedParentId) ? exportedParentId : (ctx.parentId ?? null)))
          : (ctx.parentId ?? null);

      const names = siblingNamesFor(g, parentId, siblingNames);
      let finalName = exportedFolder.name;
      let nameConflict = false;
      if (names.has(finalName)) {
        let counter = 1;
        while (names.has(`${exportedFolder.name} (${counter})`)) counter++;
        finalName = `${exportedFolder.name} (${counter})`;
        nameConflict = true;
      }
      names.add(finalName);

      const idMap = new Map<string, string>();
      const items = exportedFolder.items
        ? flattenHierarchicalItems(exportedFolder.items, undefined, idMap)
        : [];
      const usedSessionIds = new Set<string>();
      const sessions = (exportedFolder.sessions ?? []).map((s) =>
        importSession(s, items, idMap, usedSessionIds),
      );

      const defaultItems: Record<string, boolean> = {};
      for (const [oldItemId, enabled] of Object.entries(exportedFolder.defaultItems ?? {})) {
        const newItemId = idMap.get(oldItemId);
        if (newItemId) defaultItems[newItemId] = enabled;
      }
      // v2.0 exports carry no per-folder settings.
      const defaults = newFolderColumns();
      const id = await createFolder(g, {
        name: finalName,
        parentId,
        author: ctx.createdBy,
        type: exportedFolder.type === 'folder' ? 'folder' : 'template-folder',
        items,
        sessions,
        default_items: defaultItems,
        show_zone_headings: exportedFolder.showZoneHeadings ?? defaults.show_zone_headings,
        autocomplete_domain: exportedFolder.autocompleteDomain ?? defaults.autocomplete_domain,
        auto_categorize_enabled:
          exportedFolder.autoCategorizeEnabled ?? defaults.auto_categorize_enabled,
      });
      if (exportedId) folderIdMap.set(exportedId, id);
      await g.folder.update(id, {
        created_at: new Date(exportedFolder.createdAt).getTime(),
        updated_at: new Date(exportedFolder.updatedAt).getTime(),
        ...(exportedFolder.archived ? { archived: true } : {}),
      });

      foldersCreated++;
      itemsAdded += items.length;
      sessionsCreated += sessions.length;
      folderIds.push(id);

      if (nameConflict) {
        warnings.push(
          `Folder "${exportedFolder.name}" imported as "${finalName}" due to name conflict`,
        );
      }
    } catch (error) {
      errors.push(
        `Failed to import folder "${exportedFolder.name}": ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  return {
    success: errors.length === 0,
    errors,
    warnings,
    stats: { foldersCreated, itemsAdded, sessionsCreated },
    data: { folderIds },
  };
}

function flattenHierarchicalItems(
  exportedItems: ExportedTemplateItem[],
  parentPath: string | undefined,
  idMap: Map<string, string>,
): TemplateItem[] {
  const items: TemplateItem[] = [];
  let sortOrderCounter = 0;

  for (const exportedItem of exportedItems) {
    const newId = generateId();
    if (exportedItem.id) idMap.set(exportedItem.id, newId);

    const itemPath = createChildPath(parentPath, exportedItem.name);

    items.push({
      id: newId,
      name: exportedItem.name,
      type: exportedItem.type,
      path: itemPath,
      expanded: exportedItem.expanded ?? false,
      sortOrder: exportedItem.sortOrder ?? sortOrderCounter++,
      archived: false,
      defaultQuantity: exportedItem.defaultQuantity || '',
      ...(exportedItem.notes ? { notes: exportedItem.notes } : {}),
      createdAt: new Date(exportedItem.createdAt).getTime(),
    });

    if (exportedItem.children && exportedItem.children.length > 0) {
      items.push(...flattenHierarchicalItems(exportedItem.children, itemPath, idMap));
    }
  }

  return items;
}

function importSession(
  exportedSession: ExportedSession,
  items: TemplateItem[],
  idMap: Map<string, string>,
  usedSessionIds: Set<string>,
): SessionData {
  const itemStates: Record<string, ItemState> = {};

  for (const [oldItemId, exportedState] of Object.entries(exportedSession.itemStates)) {
    const newItemId = idMap.get(oldItemId);
    if (!newItemId) continue;
    itemStates[newItemId] = {
      selected: exportedState.selected,
      checked: exportedState.checked,
      selectedAt: exportedState.selectedAt
        ? new Date(exportedState.selectedAt).getTime()
        : undefined,
      checkedAt: exportedState.checkedAt ? new Date(exportedState.checkedAt).getTime() : undefined,
      ...(exportedState.notes ? { notes: exportedState.notes } : {}),
    };
  }

  const selectedCount = Object.values(itemStates).filter((s) => s.selected).length;
  const checkedCount = Object.values(itemStates).filter((s) => s.checked).length;
  const remainingCount = items.length - checkedCount;

  let id = generateId();
  if (exportedSession.id && !usedSessionIds.has(exportedSession.id)) {
    id = exportedSession.id; // reuse exported id; remap only on conflict
  }
  usedSessionIds.add(id);

  const name = exportedSession.customName === true ? exportedSession.name.trim() : '';

  return {
    id,
    ...(name ? { name } : {}),
    itemStates,
    archived: exportedSession.archived ?? false,
    viewMode: exportedSession.viewMode || 'zone-in-hierarchy',
    categoryExpanded: exportedSession.categoryExpanded ?? {},
    selectedCount,
    checkedCount,
    remainingCount,
    createdAt: new Date(exportedSession.createdAt).getTime(),
    lastActivityAt: new Date(exportedSession.lastActivityAt).getTime(),
  };
}

/** Restore or merge the exported user_settings row (preferences + view-state maps + subscription cache). */
async function importUserSettings(
  g: Graph,
  exported: ExportedUserSettings | undefined,
  ctx: JsonImportContext,
  folderIdMap: Map<string, string>,
): Promise<void> {
  if (!exported) return;
  await ensureUserSettings(g, ctx.createdBy, ctx.createdBy);
  const row = g.user_settings.all()[0]?.$data;
  if (!row) return;
  const settings = parseUserSettingsRow(row);
  const byNewFolderId = <T>(state: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(state).map(([id, v]) => [folderIdMap.get(id) ?? id, v]));
  await g.user_settings.update(settings.id, {
    default_autocomplete_domain: exported.defaultAutocompleteDomain,
    enable_auto_categorization: exported.enableAutoCategorization,
    view_folder_expanded: {
      ...byNewFolderId(exported.viewFolderExpanded),
      ...settings.view_folder_expanded,
    },
    view_template_category_expanded: {
      ...byNewFolderId(exported.viewTemplateCategoryExpanded),
      ...settings.view_template_category_expanded,
    },
    view_session_category_expanded: exported.viewSessionCategoryExpanded,
    // Subscription cache restored only when present — v2.1 exports made before the cache fields
    // were added leave the row's (default) values alone.
    ...(exported.subscriptionTier !== undefined
      ? { subscription_tier: exported.subscriptionTier }
      : {}),
    ...(exported.subscriptionStatus !== undefined
      ? { subscription_status: exported.subscriptionStatus }
      : {}),
    ...(exported.subscriptionEndsAt !== undefined
      ? { subscription_ends_at: exported.subscriptionEndsAt }
      : {}),
    ...(exported.maxLists !== undefined ? { max_lists: exported.maxLists } : {}),
    ...(exported.sessionRetentionDays !== undefined
      ? { session_retention_days: exported.sessionRetentionDays }
      : {}),
    ...(exported.subscriptionSyncedAt !== undefined
      ? { subscription_synced_at: exported.subscriptionSyncedAt }
      : {}),
  });
}
