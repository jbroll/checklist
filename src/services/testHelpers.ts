/**
 * Test Helpers.
 *
 * Exposes the rowboat relational graph plus the ported, headless g-first services to
 * `window.testExports` (and its `window.__testServices` alias) so Playwright specs can seed
 * folders / templates / items / sessions. Only active under Playwright — the `__PLAYWRIGHT__`
 * flag is injected by `e2e/fixtures/base.ts`.
 *
 * `exposeServicesToWindow` takes the bound graph `g` (from `useRowboat()` in `TestPage.tsx`).
 * Every exposed service is a plain module whose functions take `g` as their first argument (see
 * `folderRows.ts` et al). The `/test` page runs on the ANONYMOUS identity, which never syncs.
 */

import { folderOps, type RelationalGraph } from '@jbroll/rowboat-schema';
import { isTemplateFolder } from '@/hooks';
import type { FolderRow, schema } from '@/schema/folder';
import { coerceBool } from '@/schema/folderData';
import { childrenOf, createFolder, findById } from './folderRows';
import * as sessionService from './sessionService';
import * as subscriptionService from './subscriptionService';
import * as templateService from './templateService';
import * as userSettingsService from './userSettingsService';
import * as viewStateService from './viewStateService';

type Graph = RelationalGraph<typeof schema>;

/** Build the '/'-joined display path for a folder by walking its parent chain. */
function folderPath(g: Graph, id: string): string {
  const names: string[] = [];
  let cursor: string | null = id;
  while (cursor) {
    const row: FolderRow | undefined = findById(g, cursor);
    if (!row) break;
    names.unshift(row.name);
    cursor = row.parent_id;
  }
  return names.join('/');
}

/** Resolve a '/'-joined display path to a folder id (searching by sibling names). */
function findIdByPath(g: Graph, path: string): string | null {
  const segments = path.split('/').filter((s) => s.length > 0);
  let parentId: string | null = null;
  for (const segment of segments) {
    const match: FolderRow | undefined = childrenOf(g, parentId).find((f) => f.name === segment);
    if (!match) return null;
    parentId = match.id;
  }
  return parentId;
}

/**
 * Poll until `entryId` reflects `archived` in the readable snapshot. The graph propagates writes to
 * the readable view asynchronously, so a read-back taken right after `setArchived` can race it; this
 * waits (bounded) for it to settle.
 */
async function waitForArchived(g: Graph, entryId: string, archived: boolean): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    const node = g.folder(entryId);
    if (node && coerceBool(node.$data.archived) === archived) return;
    await new Promise((r) => setTimeout(r, 10));
  }
}

interface DirectoryEntry {
  id: string;
  name: string;
  type: string;
  archived: boolean;
  path: string;
  parentId?: string;
}

/**
 * Legacy `directory` compatibility shim, re-expressed over `folderOps` + the graph. Async where it
 * writes — callers must `await`.
 */
interface DirectoryShim {
  create: (
    name: string,
    isTemplate: boolean,
    parentPath?: string | null,
  ) => Promise<{ entryId: string; templateId?: string; path: string }>;
  get: (entryId: string) => DirectoryEntry | null;
  exists: (entryId: string) => boolean;
  getAll: () => Array<{ id: string; name: string; type: string; path: string }>;
  rename: (entryId: string, newName: string) => Promise<void>;
  archive: (entryId: string) => Promise<void>;
  unarchive: (entryId: string) => Promise<void>;
  delete: (entryId: string) => Promise<void>;
  move: (entryId: string, newParentId?: string | null) => Promise<void>;
  getPath: (entryId: string) => string;
}

export interface TestExports {
  /** The bound rowboat graph — seed rows directly via `g.folder.create(...)` etc. */
  g: Graph;
  templateService: typeof templateService;
  sessionService: typeof sessionService;
  viewStateService: typeof viewStateService;
  userSettingsService: typeof userSettingsService;
  subscriptionService: typeof subscriptionService;
  directory: DirectoryShim;
}

declare global {
  interface Window {
    __PLAYWRIGHT__?: boolean;
    testExports?: TestExports;
    __testServices?: TestExports;
  }
}

/**
 * Expose the graph + ported services to `window` for E2E tests. No-op unless running under
 * Playwright (`__PLAYWRIGHT__`).
 */
export function exposeServicesToWindow(g: Graph): void {
  if (!window.__PLAYWRIGHT__) return;

  const ops = folderOps(g, 'folder');

  const directory: DirectoryShim = {
    create: async (name, isTemplate, parentPath) => {
      const parentId = parentPath ? findIdByPath(g, parentPath) : null;
      if (parentPath && parentId === null) {
        throw new Error(`Parent folder not found: ${parentPath}`);
      }
      const id = await createFolder(g, {
        name,
        parentId,
        type: isTemplate ? 'template-folder' : 'folder',
        author: 'test',
      });
      // The real IndexedDB-backed graph propagates a create to the READABLE view
      // asynchronously (the app is reactive so it repaints, but a test that seeds
      // then immediately queries by id races the propagation). Wait for the row to
      // be readable before returning so subsequent test operations find it.
      for (let i = 0; i < 100 && !g.folder(id); i += 1) {
        await new Promise((r) => setTimeout(r, 10));
      }
      return {
        entryId: id,
        templateId: isTemplate ? id : undefined,
        path: folderPath(g, id),
      };
    },
    get: (entryId) => {
      const row = findById(g, entryId);
      if (!row) return null;
      return {
        id: row.id,
        name: row.name,
        type: isTemplateFolder(row) ? 'template-ref' : 'folder',
        archived: row.archived,
        path: folderPath(g, entryId),
        parentId: row.parent_id ?? undefined,
      };
    },
    exists: (entryId) => {
      const row = findById(g, entryId);
      return row != null && !row.archived;
    },
    getAll: () =>
      childrenOf(g, null).map((f) => ({
        id: f.id,
        name: f.name,
        type: isTemplateFolder(f) ? 'template-ref' : 'folder',
        path: folderPath(g, f.id),
      })),
    rename: (entryId, newName) => ops.rename(entryId, newName),
    archive: async (entryId) => {
      await ops.setArchived(entryId, true);
      await waitForArchived(g, entryId, true);
    },
    unarchive: async (entryId) => {
      await ops.setArchived(entryId, false);
      await waitForArchived(g, entryId, false);
    },
    delete: async (entryId) => {
      await ops.remove(entryId);
      // Wait for the removal (and its cascade) to land in the readable snapshot.
      for (let i = 0; i < 100 && g.folder(entryId); i += 1) {
        await new Promise((r) => setTimeout(r, 10));
      }
    },
    move: (entryId, newParentId) => ops.move(entryId, newParentId ?? null),
    getPath: (entryId) => folderPath(g, entryId),
  };

  const services: TestExports = {
    g,
    templateService,
    sessionService,
    viewStateService,
    userSettingsService,
    subscriptionService,
    directory,
  };

  window.testExports = services;
  window.__testServices = services;
}
