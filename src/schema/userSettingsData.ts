/**
 * Parse boundary for a `UserSettings` row's `rb.json` columns — the same string-round-trip
 * contract as `./folderData.ts`'s `parseFolderRow` (see that file's header for the full
 * rationale), applied to `view_folder_expanded` / `view_template_category_expanded` /
 * `view_session_category_expanded` instead of the `Folder` table's json columns.
 *
 * Reading these three columns raw off `$data` silently type-mismatches (indexing a JSON string
 * with a non-numeric key returns `undefined`, no crash) rather than throwing, but it still
 * produces the wrong values — and every caller downstream that falls back to `?? {}` on that
 * `undefined` mints a fresh object each read, which breaks `useSelect` snapshot identity and
 * infinite-loops the subscriber (see `SessionView.tsx`'s `templateCategoryExpanded` selector).
 */
import { DEFAULT_TIER_LIMITS } from '../../shared/billing.js';
import type { UserSettingsRow } from '../../shared/schema.js';

/** The settings of a user who has chosen nothing: the free tier, with beta status. */
export const DEFAULT_USER_SETTINGS = {
  default_autocomplete_domain: 'none',
  enable_auto_categorization: true,
  subscription_tier: 'free',
  subscription_status: 'beta',
  max_lists: DEFAULT_TIER_LIMITS.free.maxItems,
  session_retention_days: DEFAULT_TIER_LIMITS.free.retentionDays,
} satisfies Partial<UserSettingsRow>;

/**
 * Whether a row still lacks the defaults. A signed-out row is created with its keys only, so that
 * sign-in carries nothing the person did not set over the account's own settings.
 */
export function lacksDefaults(row: Pick<UserSettingsRow, 'subscription_tier'>): boolean {
  return row.subscription_tier === '';
}

function parseJsonColumn<T>(value: unknown, fallbackWhenNullish: T): T {
  // '' is what an unwritten json column holds.
  if (value === '') return fallbackWhenNullish;
  if (typeof value === 'string') return JSON.parse(value) as T;
  return (value as T | null | undefined) ?? fallbackWhenNullish;
}

/**
 * Parse a raw `UserSettingsRow`'s json columns (`view_folder_expanded`/
 * `view_template_category_expanded`/`view_session_category_expanded`) for reading, and fill in the
 * defaults of a row that lacks them.
 */
export function parseUserSettingsRow(row: UserSettingsRow): UserSettingsRow {
  return {
    ...row,
    ...(lacksDefaults(row) ? DEFAULT_USER_SETTINGS : {}),
    view_folder_expanded: parseJsonColumn(row.view_folder_expanded, {}),
    view_template_category_expanded: parseJsonColumn(row.view_template_category_expanded, {}),
    view_session_category_expanded: parseJsonColumn(row.view_session_category_expanded, {}),
  };
}
