# CheckList System Architecture

A collaborative, offline-first list application built on **rowboat** (a self-hosted,
sync-native relational store), **BetterAuth**, and **Stripe**.

> **Note:** CheckList's data/sync layer is **rowboat** — a relational, offline-first sync store.
> The rowboat provider and its narrow waist (the `@/rowboat` module the app imports auth + graph
> hooks from) live in `src/rowboat/`.

## Core Architecture

**Template–Session model.** A *template folder* holds a reusable list (its `items`). "Using" a
template opens a *shopping session* that tracks per-item state (in-cart / checked) **separately**
from the template, so templates stay clean. One template can back many sessions. A session is
labelled by its creation date unless the user names it (`SessionData.name`; an empty string clears
the name, since an `undefined` field write would not survive the sync wire). JSON export marks a
user-set name with `customName: true`, and import restores only those, so older exports that carry
a generated date name import as unnamed.

```
📁 Folder (organizational)          type: "folder"
   └── 📋 Template Folder           type: "template-folder"
        ├── items      (the reusable list — rb.ordered keyed map of TemplateItem)
        └── sessions   (shopping trips — rb.ordered keyed map of SessionData)
```

Folders form a tree via a self-referencing `parent_id`, not a nested document.

Session retention cleanup (`useSessionCleanup`, mounted in `AppContainer`) starts once the tree is
`ready` and archives sessions past the tier's retention window, only on lists in `mine`: a list
shared with the person is not theirs to clean.

The top-level view (folder tree vs. an open session) is driven by a hash-based history state
(`src/lib/useNavigationHistory.ts`, threaded through `AppContainer` and into `SessionView`), so
browser back/forward toggle tree↔session and the in-session edit mode. It is **nav-only**: opening a
session pushes a history entry, but a reload / pasted `#session/…` URL lands on the tree (no
deep-link/id-resolution restore).

The session view's keyboard shortcuts (`src/components/session/useSessionKeyboard.ts`) are one
`keydown` listener on `document`, off while the edit form is open. It skips events from text
fields, events with Ctrl/Alt/Meta held, already-handled events, and any event while a dialog or menu
is mounted, so Radix overlays and `ItemInput` keep their own Escape. Arrow keys move DOM focus
through the rendered `[data-item-id]` rows, so collapsed zones are skipped.

## Data model (rowboat relational schema)

The schema is authored once in Zod with rowboat's `rb.*` column helpers and shared by frontend and
backend (`shared/schema.ts`), compiled to a sync manifest via `compileSchema`. Two tables:

- **`Folder`** — a rowboat tree table. `folderColumns('folder')` supplies `id`, `owner_group_id`
  (the folder's own RBAC scope group), `name`, `parent_id` (self-FK tree), `sort_key` (order among
  siblings), `archived`, `created_by` and `created_at`/`updated_at` (epoch-ms). CheckList adds
  `type`, `expanded`, `show_zone_headings`,
  `auto_categorize_enabled`, `autocomplete_domain`, `default_items` (`rb.json`), and the two
  template payloads:
  - **`items`** — `rb.ordered(TemplateItem, { key: 'id' })`
  - **`sessions`** — `rb.ordered(SessionData, { key: 'id' })`
- **`user_settings`** — the per-user singleton (subscription tier/status/cache + view-expansion
  state). Its `id` equals the user's scope group (`= user.id`), which makes it an *identity-keyed
  singleton* (see Anonymous sessions & convergence).

Folders are created, renamed, moved, archived and removed through rowboat's `folderOps(g, 'folder')`.
Archiving writes the folder's own row only. Readers treat a folder as archived when it or any folder
above it is (`isArchivedInTree` in `src/services/folderRows.ts`), so unarchiving a folder brings back
everything under it that was not archived on its own.

The tree view reads `useFolderTree('folder')`. Its `mine` holds the tops of the account's own trees
and its `shared` holds every other visible top, such as a list shared from inside a folder the
person cannot see. The tree shows `mine`, then a "Shared with me" section when `shared` has anything
to show. While `ready` is false it shows a loading state, because the tree holds only what was made
on this device until the first pull, and New and Import are off. When `useSyncStatus` reports
`offline` it says that the lists load once the device is online. Siblings sort by `sort_key`. A drop
between two siblings moves the folder `before` the sibling after the drop zone, and a drop where the
folder already is writes nothing.

What the person may do in a folder comes from `useFolderRole` through `folderAccess`
(`src/lib/folderAccess.ts`), read with `useFolderAccess(id)`. A reader may not create, rename, move,
archive, delete or edit items and sessions. A writer may do all of those except permanent delete of
a folder (see below). An admin or the owner may also share. While the role is unknown, every action
the person can choose stays available, and a refusal is shown to them. The app makes no write they
didn't choose: opening a list creates no session, and opening a folder doesn't write its `expanded`
flag. A lost folder is read-only. An unsent item that can't be saved where it is (`role: null`, not
owner) keeps its actions but has no Share. The server checks every write, so this only decides what
the screen offers.

Permanent delete of an archived folder removes what is in it first, and the server then refuses the
folder itself unless the person writes its parent or owns the tree at the top level. So it is offered
only then (`canRemoveFolder`), and only with a known role: archiving stays with any writer. A role
is known for the person's own folders at once, also offline and signed out.

A reader, or someone whose role is unknown, opens a folder on this device only, since the `expanded`
flag lives on the shared row.

Opening a list shows its newest session. With none, `useOpenList` creates one only for a role that is
known and can write. Anyone else sees the items in `ReadOnlyListView`, which says that the list is
read-only, or that the access isn't known yet. When the role arrives and can write, the same screen
goes on to the session screen, with a session that arrived meanwhile or a new one. One creation runs
at a time per list, so a second tap can't make two.

A session screen over a list that can't be written shows the checked state but offers no checking,
New, add or view change.

A drag is offered only where the server accepts the move. Moving needs writer on the folder it
leaves and the one it enters, the top level is the owner's, and a move into another account's tree
is refused. `treeKeys` and `canDropOn` (`treeNodes.ts`) put every own folder in one tree and each
shown shared top in its own, because two shared tops may belong to two accounts. A shared folder
dropped on one of the person's own is refused for that reason. A refused target stays an enabled
drop target marked `refused` in its data, and a list is one with `isFolder: false`. The drag-end
handler ignores both: a disabled target is left out of collision detection, so the drop would land
on the nearest allowed one. A lost folder is not draggable. The drop goes to the target nearest the
dragged copy's middle. The strips between rows therefore take their room all the time
(`keepSpace`): if they appeared with the drag, the rows would shift and the copy would sit below the
pointer by the height of every strip above it. The copy keeps the offset at which the row was
grabbed, so a row grabbed near its top still lands lower than the pointer.

Work the server refused, and folders the person lost, are reported by `FolderNotices` (above the
tree) and `LostFolderNotice` (under the top of a lost tree). `FolderNotices` reads four lists and
puts none in twice: refused moves and removes (`useRefusedTreeChanges`) and unsent edits this device
gave up on (`useDroppedChanges`) share one "Changes that didn't go through" section with one
Dismiss, which clears only what was shown; `useUnplaced` lists refused new folders under "Couldn't
be placed", where "Choose a folder" is offered when `placeable` and only lists folders the person
writes that are neither lost nor archived nor set aside itself (nor below a set-aside folder), plus
the top level; `useQuarantined` lists the other refused rows under "Work that couldn't be saved",
with one "Try again" whose count of rows sent is shown after the list empties, until a new entry
appears in any of the four lists or the person dismisses it. Reason codes have one wording each in
`src/lib/refusalText.ts`, and a code with none is shown as it is. Rowboat discards unsent edits to a
row the server already holds when the group is refused (`unauthorized_group`, `unknown_group`), so
offline edits to a shared list are lost when write access was removed meanwhile. A dropped
change is never sent again. Rowboat doesn't compare a refused push with the server's row, which may
already hold the change when the reply to an earlier push was lost. The next pull overwrites the
local row, except in a folder the person can no longer read. The record doesn't tell these apart, so
the notice says that what wasn't saved won't be, and may already be gone from this device. Deleting
passes the number of unsent items the person agreed to (`DeleteFlow`). CheckList keeps a list's items and sessions as columns of its
folder row, so the SDK's count is 0 here and the question names the list's own items and sessions.
Discarding a refused change drops every unsent edit to that row, which then returns to its saved
version. A new folder is said to be unrecoverable only for the refusals that show the server does
not hold it. When more would go, the SDK deletes nothing and throws `UnsentWorkError`, and the
question is asked again with the new number. Each question's delete button is disabled for a second,
so a double click on the one before cannot answer it wherever the button lands. A list's count of
items leaves out archived items and category headings, since an item is deleted by archiving it; its
sessions are all counted. A lost folder is read-only and shows "No longer shared with you" with its
last change date. "Remove from this device" (`useForgetRows`) is on the top of a lost tree only,
because it also removes the lost rows below it. It always asks once first, because dropped edits
don't count as unsent work and this copy can be the only one. It asks again when folder and list
rows have unsent work, with their number. Rows below it that are not lost stay.

The list limit counts the lists in `mine` that are neither archived nor under an archived folder
(`useOwnListCount`, null until `ready`). Only `useFolderTree` knows which folders the account owns, so
`subscriptionService` takes the count as an argument and the screens that show or check it wait for
it. A list counts only for the owner of the tree it is in, so adding one to a folder shared with me
never checks my limit, and a list someone adds to my folder counts in mine. Nothing stops that person
when I am at my limit, because their device doesn't know my plan. Only New list checks the limit, so
import, restoring and placing a refused list can pass it (`docs/BACKLOG.md`). `getAllTemplateFolders` lists own and shared lists, leaving out archived ones and lists under an
archived folder, so Export is not offered on sessions of those.

`TemplateItem` (category/item tree, `path`-based) and `SessionData` (per-item `itemStates`, view
mode, counts) are the element schemas of the ordered columns. Read-side parsing lives in
`src/schema/folder.ts` / `folderData.ts` / `userSettingsData.ts`.

### `rb.ordered` — mergeable ordered lists

`items` and `sessions` are stored as **keyed maps** (`{ <id>: { …element, __order, __deleted? } }`),
not JSON arrays. Every mutation is a **field-level dotted-path write** (`items.<id>.checked`), so two
clients editing *different* items in the same list merge with no lost survivor — the fix for the
D1 whole-cell-LWW data-loss. The app reads/writes them through `orderedList` handles
(`src/services/folderListHandles.ts`). Display order is the `sortOrder` field in manual mode
(the ordered column's `__order` fracKey is the eventual home); a global display-only sort
preference (`manual` | `ascending` | `descending`, `src/lib/sortPreference.ts`, localStorage) switches the
`buildItemTree` / `buildCategoryTree` / `useSessionItems` comparators to `name` order (A-Z or Z-A) without
rewriting `sortOrder`. Values are validated server-side against a
keyed-map jsonSchema on push.

**Soft deletes** everywhere: rows/items are marked `archived: true` (or tombstoned), never hard
deleted.

## Sync & persistence

Rowboat is offline-first: all reads/writes hit the local store (IndexedDB in the browser) and sync
in the background with hosted rowboat (`VITE_ROWBOAT_SYNC_BASE`, push/pull). Conflict resolution is **per-column / per-json-path
last-write-wins keyed on an HLC stamp**, so concurrent edits converge deterministically. A short
epoch handshake reconciles a fresh client with the server generation. Cross-tab updates propagate
via `BroadcastChannel`.

`src/rowboat/provider.tsx` builds the provider with rowboat's `createSyncedRowboat`
(`@jbroll/rowboat-auth-betterauth-react`, "Synced provider" in its README). The factory owns the
per-identity IndexedDB store, the anonymous store's Web Lock, the anonymous claim, a sync round
every 5 s while signed in, and the Bearer token minted at `/api/auth/token`.
CheckList passes it the schema, the sync base, the schema lock's version as `appVersion`, and
`provision` (`src/rowboat/provision.ts`), which does the account-init work described under
Adopt below. The local store is named `checklist-folders`. The older `checklist` store predates the
tree table and is neither read nor deleted. The factory remembers the last signed-in author under `checklist-last-author`, so a
start with no network opens that account's store. Any change from a signed-in account to another
account or to signed out reloads the page, so nothing of the old account stays in memory; flows
that sign out mid-way, such as account merge, resume from state saved in `localStorage`.

## Backend (`backend/src/`)

An Express server on one better-sqlite3 database. It holds accounts and share invites.
Folder rows, scope groups and sync live in hosted rowboat, which the client syncs with directly.
`backend/src/index.ts` wires:

- `@jbroll/rowboat-auth-betterauth`: the BetterAuth identity provider, the JWTs hosted rowboat
  accepts, and the account delete and merge routes (`registerIdentityTables`, `mountAuthRoutes`).
- `@jbroll/rowboat-sharing`: share invites, accept and grant (`registerShareTables`,
  `mountShareRoutes`). Grants go to hosted rowboat through the remote group backend.

`backend/src/billing/` has the Stripe client, webhooks and `/api/billing/*` routes, but `index.ts`
doesn't mount them yet (see `docs/BACKLOG.md`).

A folder's `owner_group_id` is its own scope group. The client picks the group id, a new UUID, when
it creates the row, with or without a network. The push that carries the row makes the group on
hosted rowboat and links it under the parent folder's group, or under the user's root group for a
top-level folder. Moving a folder relinks its group. Until that first push a new folder can't be
shared, because its group doesn't exist on the server.

The first-run seed derives its group id from the account id (`seedGroupId`), as it does its row id,
so two devices that both seed before syncing create the same folder in the same group.

> **Hosted rowboat (StaaS).** CheckList runs against a hosted `@jbroll/rowboat-server`, which owns
> sync, storage, RBAC and group management; CheckList keeps branded auth, billing and JWT issuance.
> Prod moved from Jazz to it on 2026-12-03. See [`docs/HOSTED_ROWBOAT.md`](docs/HOSTED_ROWBOAT.md).

## Authentication & identity

- **BetterAuth** (`src/lib/auth-client.ts`) — OAuth (Google + Apple) plus an email/password path
  gated behind `CHECKLIST_TEST_AUTH` for e2e.
- **Rowboat identity:** `user.id` **is** the account; the user's root scope group is named `user.id`
  and auto-provisioned at signup. Folders are scope groups linked beneath it.

### Anonymous sessions & convergence

Anonymous users get a local, never-synced store scoped to `ANON_IDENTITY`. On sign-in,
`useAnonClaim` **adopts** that store into the authenticated account's scope (`adoptAnonStore`,
crash-resume-safe), and the provider remounts on the identity flip (`key = identity`). Each
folder keeps the group id it was created with, and the account's next push makes those groups on the
server.

The anonymous store opens only under a shared Web Lock named after it. The provider renders nothing
until the lock is granted and the store is ready, and gives the lock back after closing the store
on unmount. A claim takes that lock exclusively, so no tab writes the anonymous store while the
claim copies and deletes it. In the signing-in tab the bridge remounts to the account store and
releases the lock; a claim queued behind another tab's claim waits it out. Another tab still open
on the anonymous store blocks the claim: past rowboat's bound `useAnonClaim` reports
`blockedByOtherTab`, nothing is copied, `claiming` stays true (so first-run provisioning keeps
waiting), and `ClaimBlockedBanner` asks the user to close that tab and offers Retry (`retry()`).
Web Locks needs iOS 15.4, so the iOS app's deployment target is 15.4
(`IPHONEOS_DEPLOYMENT_TARGET` in every configuration of `ios/App/App.xcodeproj`): without it the
anonymous store cannot open and signed-in sync (`syncWithServer`) refuses to run. The generated
`ios/App/CapApp-SPM/Package.swift` keeps Capacitor's own `.iOS(.v15)` floor, which the app's
higher target overrides.

Adopt
converges **identity-keyed singletons** (a row whose `id` equals its scope key — `user_settings`) to
the one canonical `id = user.id` row instead of duplicating it (D2). Account-init provisioning
(`provision`, run once the auth session and the claim have settled, and for a signed-in user
after the first sync round that pulled) then: provisions the
`user_settings` singleton (signed out, with its keys only: a claim pushes every column written
there over the account's saved settings, so the defaults are filled in on read, and stored only once
a round shows that the account has none), seeds the default "Quick Errands" list for genuinely-new
authenticated users (anonymous stores are never seeded — they are transient and claimed on
sign-in, which duplicated the seed on every new-device login), auto-archives sessions past the tier's retention window, and re-asserts the subscription tier
authoritatively from the backend so an adopted/stale cache can't leave a paying user downgraded.

### Account merge

Two accounts can be combined via rowboat's native merge (`src/lib/account-merge.ts` is a thin fetch
client over `@jbroll/rowboat-auth-betterauth`'s routes; `src/components/auth/MergeAccountFlow.tsx` is
a two-login flow requiring source-email confirmation before finalize). The merge is group `link` +
`grant` — **no data movement** — with self-merge and chained-merge deletion guards. The confirm
screen reads the prepared source from `/api/account/merge/info` (`sourceUserId`, `sourceEmail`), and
finalize sends that `sourceUserId` back; rowboat refuses a finalize naming any other account, so a
source that prepared after the user looked is never granted admin. A merge with no prepared source
shows an error instead of a confirm.

## Folder sharing

Folders are shared through rowboat's sharing routes (invite → accept → grant into the folder's scope
group). `src/components/sharing/` holds only markup; the state comes from
`@jbroll/rowboat-sharing-react`. `ShareDialog` uses `useShareManager` for the collaborator and
pending-invite lists and for invite, remove and revoke. It offers Copy link (`sendEmail: false`) and
Email invite, and sends the folder name as `targetName` (folded to one line, cut to 200 characters)
so the email and the accept page name the list. Collaborators show by name, or by email when the
name is null; a member whose account was deleted still holds the membership and shows as "Deleted
account (<account id>)" with Remove. Below them the dialog lists, by the name of the folder each is
on, the grants and pending invites on folders under this one (`accessBelow`), each with Remove or
Revoke. A grant on a deleted folder is listed as "Deleted folder", and a grant on an account's own
root group has no Remove. `accessBelow` is null while it loads, for someone who is not an admin, and
after a failure. Only a failure makes the dialog say it couldn't load it, and the other two show
nothing. "No collaborators yet" shows only for a list that loaded, so a failure never reads as
nobody having access. A folder just created has no group on the server until its first push. When
`useFolderRole` says the person owns it and the collaborator list answers 403 `forbidden` (which a
failed request never does for someone with access), the dialog says "Saving this folder" (and that
the device is offline, when it is) and reloads after each good sync round. Any other failure shows
its error, with whatever loaded. A failed fetch (a `TypeError`, or any error when the browser is
offline) shows that the device is offline instead of an empty list, and both notices stay until the
reload after the next good round settles.

Errors are shown by `SharingError.code`: `forbidden` (not an admin of the folder), otherwise a
generic message. Sharing an account's root group is refused as `root_group`, which a folder can't
meet, because rowboat refuses a folder whose group already exists. Every message on the dialog and
the invite page ends with the error code, or the HTTP status when there is none
(`sharingErrorText.ts`), and the full error goes to the browser console. The server's own error text
is never shown; rowboat's share routes write it to the backend log.

Invites are token-based, time-limited, and server-validated (recipient email must match the
authenticated session; the sender must still have access at acceptance). `App.tsx` routes
`/invite/<64-hex token>` (`inviteTokenFromPath`) to `InviteAcceptPage`, which maps
`useInviteAcceptance` states onto its screens and redirects to `/` two seconds after an accept.
Validate answers an invite addressed to another email with `wrong_account`, which shows the Wrong
Account screen before any accept; an expired, revoked, used or unknown token, or one whose inviter's
account was deleted, shows "This invite link is no longer valid." Accept refusals each get a
sentence: `inviter_no_longer_admin` (rowboat deletes the invite, so it asks for a new one),
`grant_refused` (the sharing agent lost admin), `blocked` (the account blocked the sender),
`unknown_role` (the invite's role left the role list) and `root_group`. A 503 `undo_pending` on
accept means an undo of an earlier grant to the account in the folder's group is still owed; the
page says the invite is still valid, to try again in a minute, and to ask the owner to remove and
re-invite them if it persists. A validate answer the
invite hook cannot read shows its own message instead of a half-filled invite. A signed-out
visitor signs in first: the token is stashed in `sessionStorage` (`stashInviteToken`) so it stays
out of the OAuth callback URL, and `AuthGate` returns to the invite page with
`takeStashedInviteToken`, which drops a malformed value. When the browser refuses
`sessionStorage`, the stash returns false and the OAuth callback URL is the invite page itself.

An accept whose grant may have landed after the invite was removed, or whose grant failed partway,
is undone; an undo that fails is kept in `share_pending_revokes` and retried. The backend's
`start()` calls `retryPendingRevokes()` once, then again 60 s after each call settles, never on an
interval, since a call waits on hosted rowboat without a bound. The timer is `unref`'d and cleared
when the server `start()` returned closes. A failed call is logged as `[sharing] retrying owed
invite undos failed:`; a failed undo inside it is logged by rowboat and stays owed.

## Billing & subscriptions

Freemium tiers (Free / Plus / Premium) enforced in `src/services/subscriptionService.ts`. The active
tier is cached in `user_settings` and treated as authoritative from the Stripe-backed
`/api/billing/subscription` endpoint (`syncSubscriptionFromBackend`, re-run on login and after
checkout). Stripe client/webhooks live in `backend/src/billing/`. During **beta**
(`subscription_status: 'beta'`) all users get Plus-tier limits.

## White-label branding

`src/lib/brand.ts` switches app name, colors, logos, support addresses, and storage-key prefixes by
runtime domain (CheckList default; kjekit).

## Import / export

Full folder backup/restore (JSON) and per-list/session TXT·CSV, re-typed against the rowboat
`FolderRow` shape (plain typed rows). A JSON import gives every folder a new id and group, because
rowboat never reuses a deleted row's id and refuses another account's. See `src/services/import/` and `src/services/export/`, and
`docs/INDENTED_LIST_FORMAT.md` for the hierarchical text format.

## File structure reference

```
shared/
└── schema.ts             # rb.* schema (Folder, UserSettings) — shared frontend + backend
src/
├── schema/
│   ├── folder.ts         # rowboat FolderRow types + parse boundary
│   ├── folderData.ts     # folder row parsing
│   └── userSettingsData.ts
├── components/
│   ├── tree/ editor/ session/   # folder nav, app shell, shopping UI
│   ├── sharing/ auth/           # share dialog + invite accept; merge flow
│   ├── billing/ import/ export/
├── services/
│   ├── folderRows.ts folderListHandles.ts   # folder rows + rb.ordered handles
│   ├── templateService.ts sessionService.ts
│   ├── subscriptionService.ts sessionCleanupService.ts
│   └── import/ export/
└── lib/
    ├── auth-client.ts    # BetterAuth client
    ├── account-merge.ts  # rowboat account-merge fetch client
    └── brand.ts          # white-label branding
src/rowboat/              # provider (createSyncedRowboat), provision, auth hooks: the narrow waist
backend/src/
├── index.ts              # identity + sharing on one sqlite db
└── billing/              # Stripe client, webhooks, /api/billing routes (not mounted)
```

## Development workflow

See `CLAUDE.md` for coding standards. Outstanding features and engineering items live in `docs/BACKLOG.md`.
