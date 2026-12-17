# CheckList — backlog

> **This is the single backlog: outstanding work only.** Product features and engineering items
> both live here. When an item ships, remove it — durable behavior is folded into `ARCHITECTURE.md`,
> not left behind as a "resolved" entry. Product positioning / competitive analysis lives in
> `ROADMAP.md`; the current architecture in `ARCHITECTURE.md`.

## Product features

### Medium priority (nice to have)

| Feature | Effort | Notes |
|---------|--------|-------|
| Session comparison | 4-6h | Compare items across sessions |
| Over-limit banner | 2-3h | Banner for downgraded users exceeding free tier |

### Future consideration

| Feature | Effort | Notes |
|---------|--------|-------|
| Public demo mode | Large | Anonymous template sharing (plan in docs/) |
| Labels/tags | 6-8h | May be unnecessary given hierarchy |
| Recurring sessions | 8-12h | Auto-create on schedule |
| Undo/redo | 6-8h | Action history |
| Item photos | 6-8h | Attach images to items |
| Nutrition / calorie tracking | Large | Detailed design below (D5) — needs a product decision first |

### Explicitly not planned

- Barcode scanning
- Voice assistant integrations
- Price tracking
- Recipe import/meal planning
- Kanban/calendar views
- Gamification (streaks, points)

## Deferred feature — nutrition / calorie tracking (D5)

Per-list calorie/nutrition tracking with portion controls. A working prototype existed on the
(now-deleted) `claude/add-calorie-counter` branch (last commit `67eff69`, 2026-05). It forked
~2026-04-02 off the **pre-rowboat** `src/schemas/tree.ts`/`index.ts`, so the code predates the
rowboat schema and is not directly reusable; this entry preserves the design. **A product decision
is required first — is nutrition in scope for CheckList?**

- **Data pipeline (schema-agnostic, reusable as-is):** `scripts/bake-nutrition.ts` enriches each
  `grocery.json` entry carrying a `usdaFdcId` from USDA FoodData Central, baking `caloriesPer100g`,
  `defaultServingGrams`, `servingLabel`, and basic macros into the dataset (idempotent; needs
  `FDC_API_KEY`).
- **Service:** `nutritionService.ts` — `NutritionData` shape, `getNutrition(item)` (cached lookup
  index over the baked dataset), `computeItemCalories(item, portion)`, `sumSessionCalories(session)`.
- **UI:** `SessionCalorieContext` + calorie display woven into `SessionView`/`SessionItemRow`, a
  `PortionSheetDialog` (per-item portion/serving controls), and a `NutritionEditorDialog` (manual
  per-item nutrition override). Auto-nutrition hooks into the categorization layer.
- **Port effort:** move the per-item portion + nutrition-override fields onto the rowboat schema
  (`shared/schema.ts` — `TemplateItem`/`ItemState`, written field-level via the `rb.ordered` handles),
  and rewrite the service/UI against the current rowboat graph. The USDA bake pipeline and
  `grocery.json` enrichment carry over unchanged.

## Engineering

- **Billing routes are not mounted.** `backend/src/billing/routes.ts` (tiers, checkout, webhook)
  exists but `backend/src/index.ts` never wires it, so the deploy smoke test no longer checks
  `/api/billing/tiers`. Mount it and restore that check when billing ships.
  The production bundle (`backend/tsup.config.ts`) contains only code reachable from `src/index.ts`
  and `src/migrate-auth.ts`, so billing ships once index.ts mounts it, and `stripe.ts`'s
  `../../../shared/billing.js` import must bundle cleanly then.

- **Only New list checks the list limit.** Someone at the limit can pass it with an import
  (`importService.ts`, `jsonImporter.ts`), by restoring an archived list (`unarchiveNode`), or by
  placing a list refused in a shared folder into their own tree (`PlaceControl.tsx`). Decide whether
  these should check it.
- **Rowboat's `useShareManager` hides a refused invite's reason.** When the access request fails after
  a refused invite, the dialog says "Something went wrong" in place of the refusal. The fix belongs
  in Rowboat.
- **The share dialog says "This device is offline"** for any network error, also when only the share
  server is down.
- **An account with no live folders may get Quick Errands seeded again** on each new store, because
  the check counts only the rows that store holds. Not confirmed by a test.
- **Offline edits to a shared list are lost when write access is removed meanwhile.** Rowboat discards
  them and keeps only the column names. Keeping them needs a change in Rowboat. Accepted for the
  folder release, since people hardly edit offline.
- **A selection outlives its folder.** After the selected folder is archived or deleted, New and Import
  still put things in it, and after a permanent delete the create throws unhandled.
- **A JSON import trusts a `parentId` that isn't in the file,** and puts the folder there when a folder
  with that id exists.
- **`ci/e2e-invite` and `ci/e2e-merge` are the same script** but for the Playwright project.
- **A JSON import replaces `view_session_category_expanded` whole,** so entries for sessions that
  are not in the file are lost.
- **New and Import stay hidden** after browser Back from a read-only list until a folder is selected.
- **A stray menu separator** follows Restore in a folder's menu when Delete is hidden.
- **Folder notices have no height limit** above the tree (`TreeView.tsx`), so a long list squeezes the
  tree out.
- **`DeleteFlow`:** Cancel stays active while a delete runs, focus is lost after Cancel and after
  "Remove from this device", the confirm button overflows for one very long unbroken word, and its
  tests use `shouldAdvanceTime`, which could be timing-sensitive on a loaded host.
- **A drop in the tree misses when the row is grabbed near its top.** The target is the one nearest
  the dragged copy's middle, so a grab in about the top third of the row and a release on a folder's
  middle lands on the strip under the folder. Fix: give `closestCenter` a zero-size `collisionRect` at
  `pointerCoordinates`, with the normal rect when there are none, and add an e2e drag that grabs near
  the top.
- **Dragging in the list editor drops below the pointer** in a list that fits on the screen. Its drop
  strips appear with the drag and shift the items by 4 px each, a full row by the eighth or ninth item.
  Choosing the target by the pointer, as above, fixes it with no extra space between items.
- **`dragFixedRowTo`** (`e2e/helpers/tree.ts`) doesn't scroll its row into view as `dragRowTo` does, so a
  "nothing moves" case could pass without touching the row.
- **`TreeTop` is declared twice** (`treeNodes.ts`, `folderRows.ts`).
- **`listsIn` parses every row's items and sessions several times per change,** although `countLists`
  needs only `type` and `archived`.
- **No direct tests** for the `canRemove` guard inside `handleDelete`, or for `refused` on the reorder
  and root drop zones.
- **`InviteAcceptPage`'s "retry message without a code" test failed once** in a unit run and passed on
  rerun.

## Standing notes & rationale

- **Schema changes migrate the tenant in place.** `provision:*` migrates a tenant made from the
  schema lock's history to its last version (see `docs/HOSTED_ROWBOAT.md` → sub-project B). A local
  tenant from the schema before the folder SDK can't migrate and is recreated (`CLAUDE.md`). rowboat's
  `rowboat migrate --plan` (expand/contract classification) and `movedFrom` column renames are not
  wired into a CheckList script yet.
- **`knip.json`'s `better-auth` entry in `ignoreDependencies` has no home for its rationale** —
  `knip.json` is plain JSON and can't carry a comment. Recorded here: no source file imports
  `better-auth` directly, but the file:-linked `@jbroll/rowboat-auth-betterauth-react` package's
  built `dist` imports `better-auth/react`, which Node resolves from *this app's* `node_modules`
  (not the linked package's own). Removing the root `better-auth` dependency breaks the production
  build even though knip (correctly, from a static-import-graph view) sees it as unused.
