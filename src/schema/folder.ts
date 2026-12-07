/**
 * Folder - rowboat rb.* table for the CheckList folder/template hierarchy.
 *
 * The canonical folder/template hierarchy row (see `./tree.ts`, kept for now — other code
 * still imports it). This table only carries the *hierarchy* row shape; items/sessions
 * for template folders are ported in a later slice.
 *
 * The table DEFINITION lives in `shared/schema.ts` (repo root) so the backend host
 * (`backend/src/index.ts`) can import the identical manifest without reaching outside its
 * own `tsconfig` rootDir — see that file's header comment. This module just re-exports it
 * under the app's usual `@/schema/folder` path.
 * The provider and graph hooks are built in `src/rowboat/provider.tsx`.
 */
export {
  Folder,
  type FolderRow,
  type ItemState,
  type RawFolderRow,
  type SessionData,
  schema,
  type TemplateItem,
} from '../../shared/schema.js';
