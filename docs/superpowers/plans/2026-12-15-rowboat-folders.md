# CheckList on Rowboat Folders: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace CheckList's own folder code with Rowboat's folder SDK, so that a move changes who can see a folder, shared nested folders appear, and folder changes work offline.

**Architecture:** The `folder` table becomes a Rowboat tree table: each row has its own access group, linked to its parent folder's group, and the client picks the group id. `folderOps` and the folder hooks replace `src/services/folderOps.ts` and most of `useCheckListHierarchy.ts`. Items and sessions stay columns on the folder row.

**Spec:** `/home/john/src/rowboat-wt1/docs/superpowers/specs/2026-12-15-tree-groups-design.md`. Once Rowboat lands, the spec is folded into `/home/john/src/rowboat/docs/architecture.md` ("Folders" in `docs/data-layer.md` has the API).

## Before starting

Rowboat's folder SDK must be on its `main`. Check that `/home/john/src/rowboat/packages/schema/src/folders.ts` and `/home/john/src/rowboat/packages/react/src/folders.ts` exist. **If either is missing, stop and tell the user.** The signatures below come from Rowboat's plan. Where the landed code differs, the code wins.

## Global Constraints

- Work on branch `rowboat-folders`. Do not land it on `main`, deploy, provision a hosted tenant or touch production data. All three apps and the Rowboat service go live together, and the user directs that release.
- Never change Rowboat from this session. Report a bug or a missing feature to the user for the Rowboat session, with the shortest sequence that shows it.
- Never open a PR, never bypass hooks, no `any`, no silent fallbacks: a missing row, hook or group throws.
- Run only named unit test files locally. Playwright runs on the CI host only (`sci push checklist/e2e`).
- Run `git commit` bare and in the background, and wait for it.
- No code that reads the old shape. A converter in Rowboat rewrites the production database once, at release.
- Docs change in the commit that changes the behavior. Delete this plan in the branch's last commit.

## SDK used here

```ts
// @jbroll/rowboat-schema
folderColumns("folder") // id, owner_group_id (tree scope), parent_id (nullable), name, sort_key, archived, created_by, created_at, updated_at
folderOps(g, "folder"): {
  create({ name, parentId, author, ...appColumns }): Promise<string>; // makes the row id and group id; new rows sort last
  rename(id, name); move(id, parentId, before?); setArchived(id, archived); // the row only
  remove(id); // children first
  uniqueName(parentId, base): string;
}
// @jbroll/rowboat-react
useFolderTree("folder"): { mine; shared; byId(id); ready }   // nodes have children and lost
useFolderRole("folder", id): { role: "reader" | "writer" | "admin" | null; isOwner; lost } | undefined // undefined while unknown
useUnplaced("folder"): { items; place(id, parentId); discard(id, content?) }
useRefusedTreeChanges(): { changes; clear() } // clears only what it showed
useDroppedChanges(): { changes; clear() }
useQuarantined(): { items; retry(); rehome(table, id, group); discard(table, id, content?) } // items have content, and pendingCreate when new
useForgetRows(): (table, id, { discardUnsent?: number }) => Promise<void> // lost rows only
// @jbroll/rowboat-sharing-react
useShareManager(...).accessBelow // null, or direct grants and pending invites at or below a folder
```

What these do that isn't visible in the signatures:

- **Ownership comes from the server.** A folder is the person's own when their account owns its group. `created_by` only says who made it, so never use it to decide whose it is.
- **`useFolderRole`** answers `{ role: null, isOwner: false, lost: false }` for an unsent item that can't be saved where it is. It answers offline from the last reply. A role change that gives or takes no access shows when the page is next opened or brought to the front, after a reconnect, or after a refused write.
- **`folderOps` reads the stored rows**, so a folder can be renamed, moved or filled straight after `create` resolves. Two creates started together have no fixed order. `uniqueName` is synchronous and may miss a name created a moment ago.
- **`accessBelow`** is `null` while it loads, after a failure and for anyone but an admin. Never show `null` as an empty list. A grant with `removed: true` is on a deleted item: show it as one, with Remove. Remove a grant from a deeper item with `remove(accountId, grant.group)`. A grant with `group === accountId` can't be removed (400 `root_owner`), so offer no button.
- **`useDroppedChanges`** lists unsent edits that this device gave up on. Show it wherever refused changes are shown. It can name an edit that was in fact saved, when the reply to it was lost.
- **`useQuarantined`** lists every refused row that `useUnplaced` doesn't, such as content added offline to a folder whose access was then lost. An app must show both lists, because nothing else tells the person about that work. `retry()` sends every refused row again and resolves to their number. Offer it beside Discard, because a row can stay listed after access is back. Where someone has since removed or replaced the row, theirs stays and the retried text is gone without a notice.
- **Deleting unsaved work takes the number the person agreed to.** `useForgetRows` takes it as `discardUnsent`, both `discard`s as `content`, and none means 0. When more would go, nothing is deleted and `UnsentWorkError` carries the present `count`: ask again with that number. For `useForgetRows` it counts new rows and changed ones, so say "items with work that was never saved", not "new items". The second question must not reuse the button of the first, or a double click answers it. `discard` deletes a new item, but for a refused change only the change goes.
- **Sharing a folder just created:** the server makes its group with the next push, so for a few seconds, or until the device is online, `useShareManager` answers that the owner isn't an admin. Show "Saving this folder" when `useFolderRole` says `isOwner`, and call `reload` after each good sync round (`useSyncStatus().lastGoodAt`). Say so when the device is offline, or when the folder is in `useUnplaced`. Add a test for it to the task that changes the share dialog. Adoption at sign-in has the same gap.
- **Tests:** a store that implements `MutableStore` needs `stored(table)`. A faked pull reply for a tree table needs `groups` and `foreignGroups`.
- **`useFolderTree`** returns `ready: false` until ownership is known: show a loading state, not an empty list. Archived and lost rows are included. An unsent item whose folder is gone is in neither `mine` nor `shared`. It shows in `useUnplaced`, so an app without that list seems to lose it.
- **`useUnplaced`** items carry `content`, the number of unsent rows that `discard(id)` deletes too. Say so before discarding. Offer a new place only when `placeable` is true.

`createSyncedRowboat` returns these hooks already bound to the account's store.

## Already in place

- `src/services/folderRows.ts` has `newFolderColumns()`, the default of every column a new folder's creator doesn't choose, and `isArchivedInTree(g, id)`, which asks whether a row or an ancestor is archived. `countUserLists`, `getAllTemplates` and the single-list exporter use the second.
- `src/test/folderRow.ts` has `makeFolderRow`, which every test that needs a full folder row uses. A column change goes there and in `newFolderColumns`.
- Archive still writes the whole subtree. It changes to the row alone in Task 2, together with the converter, because restoring a folder archived the old way would otherwise leave its children hidden.

## Decisions

- **Archive** changes only the row. Everything under an archived folder is hidden because its ancestor is. Today archive writes the flag on the whole subtree. The converter clears `archived` on rows below an archived folder, so that restoring the top restores them.
- **Order** is `sort_key`, not `created_at`. The converter fills it from today's order.
- **Writers** may create, rename, move, archive and delete inside a folder shared with them. Readers may not. Sharing needs admin.
- **`sharing_mode`** is dropped: nothing reads it.
- **Merge and billing** don't change.

## Review Focus

1. A new account signs in on two devices at once: one "Quick Errands" list, and nothing set aside (Task 2).
2. A folder shared with Bo sits inside a folder Bo can't see: Bo sees it under "Shared with me" (Task 3).
3. Ann moves a list out of a folder shared with Bo: Bo stops receiving it, and his copy says "No longer shared with you" (Tasks 3 and 5).
4. Bo, offline, adds a list to a folder that Ann deletes: the list is offered under "Couldn't be placed" with its items (Task 5).
5. A list inside an archived folder stays out of every place that lists templates and out of the list limit (Task 3).

---

### Task 1: Schema

**Files:** Modify `shared/schema.ts`, `shared/schema.lock.json` (generated), `src/schema/folder.ts`, `src/schema/folderData.ts`. Test: the existing schema and `folderData` tests.

**Model:** `sonnet` — the lock and the client upgrade path need judgment.

- [ ] **Step 1: Write the failing test**: the compiled schema's `relations.trees.folder` is `{ parentKey: "parent_id" }`, `folder` has `sort_key`, and it has no `sharing_mode`.
- [ ] **Step 2:** Spread `folderColumns("folder")` into `Folder` in place of the columns it supplies. Keep `type`, `expanded`, `items`, `sessions`, `default_items`, `show_zone_headings`, `auto_categorize_enabled` and `autocomplete_domain`. Delete `sharing_mode`.
- [ ] **Step 3:** Rowboat can't turn an existing table into a folder table by migration. `schema:lock` would record the change as the next version, but the server and the client refuse it. So the app starts a new schema history. Delete `shared/schema.lock.json`, then run `npm run schema:lock` and `npm run schema:check`, which gives version 1. Keep `migrations: []`. Change `app: 'checklist'` in `src/rowboat/provider.tsx` to a new store name, and check what else uses the old one. Leave the old store alone and import nothing from it. Signed-out data in it doesn't come over (decided 2026-12-16), and signed-in people sync with the old app before the release.
- [ ] **Step 4:** Recreate the local dev tenant (`npm run provision:local`) and confirm the app loads.
- [ ] **Step 5:** This commit can't pass the type-check alone, so Tasks 1 and 2 share one commit at the end of Task 2.

### Task 2: Create, change and seed folders through the SDK

**Files:** Delete `src/services/folderOps.ts` and its test. Modify `src/services/folderRows.ts`, `src/hooks/useCheckListHierarchy.ts`, `src/services/defaultData.ts`, `src/rowboat/provision.ts`, `src/services/import/{importService,jsonImporter,validators}.ts`, `src/hooks/` and components that pass `mintGroup` (`TreeView.tsx`, `useImportDialog.tsx`, `AppContainer.tsx`), `src/test/rowboat.ts`, `src/services/testHelpers.ts`.

**Model:** `opus` — the seed and the importer write rows with fixed ids.

**Interfaces:**
- Produces, in `folderRows.ts`:

```ts
newFolderColumns() // exists; drop what folderOps.create supplies (archived) and sharing_mode
// For the seed and the JSON importer, which choose the row id. Everything else uses folderOps.create.
export async function createFolderWithId(g: Graph, row: { id: string; groupId: string; name: string; parentId: string | null; author: string } & Partial<AppColumns>): Promise<void>;
export async function seedGroupId(accountId: string): Promise<string>; // a lowercase UUID made from SHA-256 of `checklist:seed:${accountId}`
```

- `mintGroup` disappears from the app's own code.

- [ ] **Step 1: Write failing tests**: `seedGroupId` gives the same UUID twice and different ones for two accounts; two graphs seeding the same account write the same row id and the same group; adding a folder makes no server request; an imported file keeps its free folder ids, gives each folder its own new group and keeps the file's order; moving a folder before a sibling puts it there (today `moveNodeToIndex` ignores the index); deleting a folder removes its children first; `(2)`, `(3)` names still come out the same.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `addFolder`, `renameNode`, `moveNode`, `moveNodeToIndex`, `archiveNode`, `deleteNode` and `generateUniqueName` in `useCheckListHierarchy` call `folderOps`. The seed keeps the row id `quick-errands-<author>` and uses `seedGroupId`, because the server refuses a second create of the same row under another group (`id_taken`).
- [ ] **Step 4: Run** the changed test files, `npm run type-check` and `npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: folders on Rowboat's folder SDK`

### Task 3: Show "mine" and "shared with me"

**Files:** Delete `src/components/tree/buildFolderTree.ts`. Modify `src/components/tree/{TreeView,FolderNodeView}.tsx`, `treeTypes.ts`, `useTreeDragDrop.ts`, `useTreeActions.ts`, `src/hooks/useCheckListHierarchy.ts`, the list-limit check in `AppContainer.tsx` and `src/services/subscriptionService.ts`. Tests beside each.

**Model:** `sonnet`

- [ ] **Step 1: Write failing tests**: own folders are in the main tree; a shared folder is under "Shared with me", also when its parent isn't visible; siblings sort by `sort_key`; a template under an archived folder is missing from `getAllTemplateFolders`; the list limit counts only lists in the account's own tree; a drop between two siblings passes the right `before`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with `useFolderTree`. Use `isArchivedInTree` in the readers that don't yet; `grep -rn "folder.all()" src` finds them. `DialogManager` finds the list for a session export through `getAllTemplateFolders`, so once that leaves out archived lists, hide Export on their sessions or it does nothing when clicked.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: show folders shared with me`

### Task 4: Roles in the tree and the share dialog

**Files:** Modify `FolderNodeView.tsx`, the list editor's entry point, `src/components/sharing/ShareDialog.tsx`. Tests beside each.

**Model:** `sonnet`

- [ ] **Step 1: Write failing tests**: a reader sees no New, Rename, Move, Archive or Delete and can't edit items; a writer sees them and no Share; an admin sees Share; while the role is unknown the actions stay available, because a refused change is not lost; the share dialog lists direct grants and pending invites on folders below this one, and each can be removed.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with `useFolderRole` and `accessBelow`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: roles in shared folders`

### Task 5: Refused changes and lost folders

**Files:** Create `src/components/tree/FolderNotices.tsx`. Modify `TreeView.tsx`, `FolderNodeView.tsx`. Tests beside each.

**Model:** `sonnet`

- [ ] **Step 1: Write failing tests**: a lost folder shows "No longer shared with you", the date of its last change and "Remove from this device", and is read-only; a refused move shows one plain message naming the folder, with a dismiss button that calls `clear`; "Couldn't be placed" lists each set-aside folder and "Choose a folder" calls `place` and is offered only when the item is `placeable`; discarding one warns that its unsent items will be deleted; rows added offline to a folder whose access was then lost are listed, from `useQuarantined`, with one "Try again" for the list and a Discard for each; "Remove from this device" with such rows below asks first, naming how many will be deleted; nothing shows when there is nothing to report.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Message text by code: `parent_changed` "Someone else moved it first", `not_writer` "You can't change that folder", `not_empty` "It still has something in it", `parent_gone` "That folder was deleted", `tree_cycle` "It would end up inside itself", `other_owner` "It belongs to someone else", and `id_taken`, `group_exists` and `group_invalid` "This folder can't be saved". Any other code shows the code.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: show refused folder changes and lost folders`

### Task 6: End to end, and docs

**Files:** Modify `e2e/folders-authed`, `e2e/sharing-closed-loop`, `e2e/new-device-login`, `e2e/export-import`, `ARCHITECTURE.md`, `docs/HOSTED_ROWBOAT.md`, `docs/BACKLOG.md`, `CLAUDE.md`.

**Model:** `sonnet`

- [ ] **Step 1: Write the e2e cases**: move a list out of a shared folder and the other account stops receiving changes to it; share a nested folder and the other account sees it; create, move and delete offline, then reconnect and see all three on a second device; a writer adds a list to a shared folder and its owner sees it; a signed-out folder keeps its contents after sign-in.
- [ ] **Step 2:** Run each with `sci push checklist/e2e:<spec>`. Expected: PASS.
- [ ] **Step 3:** Correct the docs. `ARCHITECTURE.md:101-112` still describes `POST /api/folders/group`, and `:139` says sign-in mints a group per folder.
- [ ] **Step 4: Commit** `test: shared folder flows; docs`. Then report that the branch is ready for the joint release, and list anything the converter must know.

## Facts from the survey (2026-12-15, `main` at 61c9da6)

- Schema `shared/schema.ts:56-107`. Hook `useCheckListHierarchy.ts:108-126` creates. `folderOps.ts:102-112` moves by writing `parent_id` only, which is the access bug.
- Importer: `importService.ts:203-231`, `jsonImporter.ts:46`, `:268-318`. Seed: `defaultData.ts:110-129`, `provision.ts:37`.
- Sharing: `ShareDialog.tsx:44-74`, `InviteAcceptPage.tsx:57-110`, `backend/src/index.ts:190-211`, pending revokes `:108-125`. There is no "leave" action, and this plan adds none.
- The JSON export leaves out shares and makes new item ids. The release doesn't depend on it.
