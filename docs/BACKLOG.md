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

- **Who pays for a list in a folder shared with me.** Adding one checks the adder's own list
  limit, although the list does not count toward it. Decide the billing rule, then change the
  condition in `AppContainer.handleAddFolder` and `handleAddTemplateClick`.
- **Rowboat's `useShareManager` hides a refused invite's reason.** When the access request fails after
  a refused invite, the dialog says "Something went wrong" in place of the refusal. The fix belongs
  in Rowboat.
- **A failed collaborator load still says "No collaborators yet"** in the share dialog.
- **The share dialog says "This device is offline"** for any network error, also when only the share
  server is down.
- **A device that never saw a folder's deletion can seed Quick Errands again** until the server's
  deletion reaches it. Not confirmed by a test.
- **A JSON import replaces `view_session_category_expanded` whole,** so entries for sessions that
  are not in the file are lost.
- **A drop on a list lands on the nearest folder,** because lists are disabled drop targets under
  `closestCenter`.
- **New and Import stay hidden** after browser Back from a read-only list until a folder is selected.
- **`ReadOnlyListView` does not recheck access** when the person's role changes to writer while it is open.
- **A stray menu separator** follows Restore in a folder's menu when Delete is hidden.
- **Folder notices have no height limit** above the tree (`TreeView.tsx`), so a long list squeezes the
  tree out.
- **`DeleteFlow`:** Cancel stays active while a delete runs, focus is lost after Cancel and after
  "Remove from this device", the confirm button overflows for one very long unbroken word, and its
  tests use `shouldAdvanceTime`, which could be timing-sensitive on a loaded host.
- **"1 item with work that was never saved go with it"** (`FolderNotices.tsx`) has the wrong verb for
  a count of one. The count is always 0 today, because CheckList keeps a list's items in its row.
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
