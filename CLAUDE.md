# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

CheckList - Shared Checklists. Built on **rowboat** (a self-hosted, sync-native relational store) and
BetterAuth.

> CheckList's data/sync layer is **rowboat** — a self-hosted, relational, offline-first sync store.
> The rowboat provider (built with rowboat's `createSyncedRowboat`) and the narrow waist the app
> imports auth + graph hooks from both live in `src/rowboat/` (`@/rowboat`). Subscription tier policy is CheckList's own, in `shared/billing.ts`.

**Key Features**:
- Hierarchical template organization
- Session-based shopping tracking
- Real-time sync across devices, offline-first with automatic background sync
- Multi-provider OAuth (Google + Apple)
- Freemium subscription tiers with Stripe billing
- White-label branding support (CheckList, kjekit)
- Mobile apps via Capacitor (Android/iOS)

## Technology Stack

- **Frontend**: React 18 + TypeScript + Vite
- **Data / sync**: rowboat (`@jbroll/rowboat-*`) — a relational, offline-first, sync-native store
  (IndexedDB on the client, a self-hosted `@jbroll/rowboat-server` tenant serving the data plane)
- **Authentication**: BetterAuth via rowboat's identity provider (`@jbroll/rowboat-auth-betterauth`)
  - OAuth Providers: Google + Apple
- **Billing**: Stripe (subscriptions, customer portal)
- **UI**: Tailwind CSS + Radix UI + Framer Motion
- **Mobile**: Capacitor (Android/iOS)
- **Build Tool**: Vite

## Development Commands

```bash
npm install              # Install dependencies
npm run dev             # Start BOTH frontend (5173) and backend (3001)
npm run dev:frontend    # Start frontend only
npm run dev:backend     # Start backend only
npm run build           # Build for production
npm run preview         # Preview production build
npm run lint            # Run Biome linting
npm run type-check      # Run TypeScript type checking
npm run test:run        # Run unit tests (Vitest)
npm run test:e2e        # Run E2E tests (Playwright)
npm run check           # Run type-check + lint + tests
```

**IMPORTANT**: The app requires BOTH frontend and backend to be running for authentication and data
persistence (sync) to work. Always use `npm run dev` to start both servers.

## Git Commit Rules

**Pre-commit**: Runs type-check, lint and unit tests locally, then E2E on the CI host via
`sci` (`ci/e2e`). Never run `npm run test:e2e` or `npx playwright test` on the laptop; dispatch
`sci push checklist/e2e` instead.
    ALL HOOK CHECKS MUST PASS
    YOU MAY NOT BYPASS THE COMMIT HOOKS

    Non-code changes do not run the commit checking hooks

## Project Structure

```
checklist/
├── shared/
│   └── schema.ts          # rb.* schema (Folder, UserSettings) — shared frontend + backend
├── src/
│   ├── schema/
│   │   ├── folder.ts      # rowboat FolderRow types + read/parse boundary
│   │   ├── folderData.ts  # folder row parsing
│   │   └── userSettingsData.ts
│   ├── lib/
│   │   ├── auth-client.ts # BetterAuth client
│   │   ├── account-merge.ts # rowboat account-merge fetch client
│   │   ├── brand.ts       # White-label branding config
│   │   └── utils.ts       # Helper functions
│   ├── rowboat/              # narrow waist: provider (createSyncedRowboat), provision, auth hooks
│   ├── components/
│   │   ├── AuthGate.tsx   # Auth wrapper component
│   │   ├── tree/          # Tree view (folders and items); FolderNotices, LostFolderNotice
│   │   ├── editor/        # App container and routing
│   │   ├── session/       # Shopping session interface
│   │   ├── sharing/ auth/ # Share dialog + invite accept; account-merge flow
│   │   ├── billing/       # Subscription and upgrade UI
│   │   ├── import/ export/
│   │   └── ui/            # Base UI components (Radix UI)
│   ├── services/
│   │   ├── folderRows.ts folderListHandles.ts   # folder creation + reads, rb.ordered handles
│   │   ├── templateService.ts sessionService.ts sessionCleanupService.ts
│   │   ├── subscriptionService.ts # Billing and tier limits
│   │   └── import/ export/
│   ├── App.tsx            # Root component
│   └── main.tsx           # Entry point
├── backend/               # rowboat auth + identity + sync + sharing + Stripe (one sqlite db)
├── public/                # Static assets
├── ARCHITECTURE.md        # System overview
├── README.md              # Getting started
├── QUICKSTART.md          # Quick setup
└── CLAUDE.md              # This file
```

## rowboat integration

Rowboat is a relational store that syncs across devices in real-time, offline-first. See
`ARCHITECTURE.md` for the system overview.

**Key concepts**:
- **Relational schema**: tables authored in Zod with `rb.*` column helpers, compiled to a sync
  manifest by `compileSchema`. Two tables: `folder` and `user_settings` (`shared/schema.ts`).
- **RelationalGraph**: the reactive client view of the synced rows (`RelationalGraph<typeof schema>`).
  Reads/writes flow through the service layer, never a nested-document tree.
- **Scope-group RBAC**: rows are owned by a scope group (`owner_group_id`); each folder
  has its own group, linked under its parent's (or the user's root group). The client picks the group
  id and the push makes the group. Authorization is scoped pull + gated push.
- **Sync**: local-first writes hit IndexedDB and sync in the background to **hosted rowboat**
  (`VITE_ROWBOAT_SYNC_BASE`, cross-origin, `Authorization: Bearer`); conflict resolution is
  per-column / per-json-path last-write-wins (HLC).

### Schema syntax (rowboat `rb.*`)

Tables are hand-authored in Zod with `rb.*` column types (`shared/schema.ts`):

```typescript
import { folderColumns, rb } from '@jbroll/rowboat-schema';
import { z } from 'zod';

export const Folder = z.object({
  ...folderColumns('folder'),          // id, owner_group_id, name, parent_id, sort_key, archived, …
  type: rb.text(),
  items: rb.ordered(TemplateItem, { key: 'id' }),   // mergeable keyed-map list
  sessions: rb.ordered(SessionData, { key: 'id' }),
  default_items: rb.json(z.record(z.string(), z.boolean())),
});

export const schema = { folder: Folder, user_settings: UserSettings };
```

**Key patterns**:
- Primitives: `rb.text()`, `rb.int()`, `rb.bool()`, `rb.json(zodSchema)`.
- Relations: `rb.scope()` (owner group), `rb.parent('table')` (self/other FK), `rb.ref('table')`.
- **`rb.ordered(Element, { key })`** for lists (items/sessions): stored as a keyed map
  `{ <id>: { …element, __order } }` with **field-level dotted-path merge**, so concurrent edits to
  different items don't clobber each other. Never rewrite the whole list value.

## BetterAuth integration

BetterAuth is wired as rowboat's identity provider (`@jbroll/rowboat-auth-betterauth`).

**Authentication flow**:
1. User authenticates through BetterAuth (Google/Apple OAuth; email/password for e2e).
2. `user.id` IS the account; the user's root scope group (`= user.id`) is auto-provisioned at signup.
3. Anonymous users work offline in a local store; on sign-in `useAnonClaim` adopts that data into the
   account's scope (see ARCHITECTURE.md → Anonymous sessions & convergence).

**Files**:
- `src/lib/auth-client.ts` - BetterAuth client
- `src/rowboat/provider.tsx` - the rowboat provider, built with `createSyncedRowboat` (store, sync
  loop, token, anonymous claim)
- `src/rowboat/provision.ts` - account-init: the settings row and the Quick Errands seed

## Environment Variables

Required variables (see `.env.example`):

```env
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
EMAIL_SIGNIN_ISSUER=https://auth.rkroll.com
APPLE_CLIENT_ID=...
APPLE_CLIENT_SECRET=...
VITE_API_URL=http://localhost:3001
AUTH_DB_PATH=./data/auth.db        # backend sqlite (auth + identity + sync)
STRIPE_SECRET_KEY=...
STRIPE_WEBHOOK_SECRET=...
```

## Common Development Patterns

### Working with the rowboat graph

Reads and writes go through the service layer (`src/services/`), which operates on the reactive
`RelationalGraph`. The graph is reactive — subscribe via the rowboat hooks; do **not** mirror graph
data into `useState`.

- **Row writes** are field-level (`g.folder.update(id, { name: 'New Name' })`), not whole-object
  replacements.
- **Ordered lists** (`items`/`sessions`) are mutated through the `orderedList` handles in
  `src/services/folderListHandles.ts` (`append` / `setField` / `move` / `remove`) — this is what makes
  concurrent item edits merge. Never `push`/`splice` a whole list value.
- **Soft delete**: mark `archived: true` (or tombstone via the handle), never hard-delete.
- **Own and shared folders** come from `useFolderTree('folder')` (`@/rowboat`): `mine` is the account's
  own trees, `shared` everything else visible. The list limit is `useOwnListCount()`, a number or null
  while not `ready`. A list counts only for the tree's owner, so adding one to a shared folder checks no
  limit. Pass the count into `subscriptionService`; never work out ownership from `created_by`.
- **What the person may do in a folder** comes from `useFolderAccess(id)` (`write`, `share`, `owner`),
  which wraps `useFolderRole` in one rule, `folderAccess` (`src/lib/folderAccess.ts`). Don't compare roles
  in components. Any new write path checks `write`: a reader's write is refused and dropped. A write the
  person didn't choose, such as the session made by opening a list (`useOpenList`), checks `known` too. Permanent delete of a
  folder also needs `canRemoveFolder`, because it removes the contents before the server can refuse.
- **Refused and lost work** is shown by `FolderNotices` and `LostFolderNotice` from `useUnplaced`,
  `useQuarantined`, `useRefusedTreeChanges`, `useDroppedChanges` and `useForgetRows`. Deleting takes the
  number of unsent items the person agreed to and handles `UnsentWorkError` (`DeleteFlow`). Removing a
  lost folder from the device always asks first, since its copy can be the only one. Reason
  wording is `src/lib/refusalText.ts`.
- **Moving a folder** is `moveNode(id, parentId, before?)`, with `before` the id of the sibling it goes
  ahead of.

```typescript
// Soft delete — never splice a list
// ❌  rewrite whole list
// ✅  handle-based, field-level:
itemsList(g, folderId).setField(itemId, 'archived', true);
```

## Key Implementation Notes

### Hierarchical Organization

- **Templates** are organized in a folder tree via `parent_id` (self-FK), path strings for display.
- **Discriminated folders**: `Folder.type: "folder" | "template-folder"`.
- **TemplateItems** have `type: "category" | "item"` for internal hierarchy.

### Shopping Sessions

- Sessions track shopping state **separately** from templates (templates stay clean).
- `ItemState` maps itemId → shopping state (in-cart, checked).
- Multiple sessions can reference the same template.

### Soft Deletes

Always mark `archived: true` (via the service/handle layer) instead of removing rows or list
elements. Ordered-list removal tombstones the element (`__deleted`), never a whole-value rewrite.

## Testing & Building

```bash
npm run type-check   # TypeScript validation
npm run lint         # Code linting
npm run test:run     # Unit tests
npm run test:e2e     # E2E tests
npm run test:e2e:invite  # Invite closed-loop E2E (needs GreenMail; see e2e/INVITE_TESTING.md)
npm run build        # Production build
npm run preview      # Test production build
```

## Troubleshooting

**Build errors**:
- Clear `node_modules` and reinstall
- Check TypeScript errors: `npx tsc --noEmit`

**OAuth not working**:
- Check credentials in `.env`
- Verify redirect URIs in OAuth console

**Data not syncing**:
- Sync no longer touches CheckList's backend — it goes to **hosted rowboat**. Confirm `dev:rowboat`
  is up on :3020 and that `.env.tenant.local` exists (`npm run dev` runs and provisions both).
- Check the network tab for `POST <VITE_ROWBOAT_SYNC_BASE>/{sync,pull}`. Nothing should hit
  `localhost:3001/api/sync` — that data plane is deleted.
- **Every request 401s** → issuer mismatch: the JWT's `iss` comes from `FRONTEND_URL` (the origin the
  browser reaches `/api/auth` on), and it must equal what `provision:*` registered. See
  `docs/HOSTED_ROWBOAT.md` → sub-projects C+D.
- **Pull works, push is blocked** → a CORS preflight rejecting `Content-Encoding` (the client gzips
  push bodies); same doc section.
- A schema change needs a new lock entry: run `npm run schema:lock` and commit
  `shared/schema.lock.json`. `provision:*` refuses a stale lock, and re-running it migrates a tenant
  made from this lock's history to the new version. The client's sync `appVersion` is the lock's
  last version (`shared/schemaVersion.ts`), so ship the new bundle before migrating a deployed tenant.
- A local tenant made before the folder SDK schema has a different history and can't migrate to
  this one. Stop `npm run dev`, delete `.rowboat-dev/`, and start it again: `scripts/dev-rowboat.sh`
  then deletes `rowboat-tenant.local.json` and provisions a new tenant. Production is rewritten by
  Rowboat's release converter.

## Important Notes for AI Assistants

- **The rowboat graph is reactive** — subscribe via the rowboat hooks; don't mirror it into `useState`.
- **Writes are field-level** — update individual columns / list elements; don't rewrite whole rows or
  whole ordered-list values (that reintroduces the D1 concurrency data-loss).
- **Ordered lists go through `folderListHandles`** — `append`/`setField`/`move`/`remove`.
- **Sync is automatic** — local-first writes sync in the background; no manual API calls needed.
- **Always soft delete** — `archived: true` / tombstone, never splice/remove.
- **Templates stay clean** — session state is tracked separately in `SessionData`.
- **Only `src/rowboat/**`** (the narrow waist) may touch the underlying sync framework directly;
  everything else imports the provider/auth hooks from `@/rowboat`.

## Documentation

- **README.md** - Getting started and setup
- **QUICKSTART.md** - Quick setup guide
- **ARCHITECTURE.md** - System architecture overview
- **DEPLOY.md** - Deployment instructions
- **docs/BACKLOG.md** - Single project backlog (outstanding features + engineering)
- **docs/HOSTED_ROWBOAT.md** - Hosted-rowboat (StaaS) architecture and the cutover sub-projects (all landed; prod on rowboat since 2026-12-03)
- **docs/INDENTED_LIST_FORMAT.md** - Hierarchical text import/export format
- **docs/archive/** - Landed implementation plans + execution logs
- **BetterAuth Docs**: https://better-auth.com/docs
```
