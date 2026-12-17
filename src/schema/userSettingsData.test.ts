import { describe, expect, it } from 'vitest';
import type { UserSettingsRow } from '../../shared/schema.js';
import { DEFAULT_USER_SETTINGS, parseUserSettingsRow } from './userSettingsData';

// What the store holds for a row created with its keys only.
const keysOnly = {
  id: 'u1',
  owner_group_id: 'u1',
  default_autocomplete_domain: '',
  enable_auto_categorization: false,
  subscription_tier: '',
  subscription_status: '',
  subscription_ends_at: 0,
  max_lists: 0,
  session_retention_days: 0,
  subscription_synced_at: 0,
  view_folder_expanded: '',
  view_template_category_expanded: '',
  view_session_category_expanded: '',
} as unknown as UserSettingsRow;

describe('parseUserSettingsRow', () => {
  it('reads a row created with its keys only as the defaults', () => {
    expect(parseUserSettingsRow(keysOnly)).toEqual({
      ...keysOnly,
      ...DEFAULT_USER_SETTINGS,
      view_folder_expanded: {},
      view_template_category_expanded: {},
      view_session_category_expanded: {},
    });
  });

  it('keeps view state written to such a row', () => {
    const row = { ...keysOnly, view_folder_expanded: '{"f1":true}' } as unknown as UserSettingsRow;
    expect(parseUserSettingsRow(row).view_folder_expanded).toEqual({ f1: true });
  });

  it("keeps an account's own values", () => {
    const row = { ...keysOnly, subscription_tier: 'plus', default_autocomplete_domain: 'grocery' };
    expect(parseUserSettingsRow(row)).toMatchObject({
      subscription_tier: 'plus',
      default_autocomplete_domain: 'grocery',
      enable_auto_categorization: false,
    });
  });
});
