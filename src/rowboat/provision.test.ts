import { ANON_IDENTITY, type RowboatDb } from '@jbroll/rowboat-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ensureUserSettings: vi.fn(async () => undefined),
  seedDefaultFolders: vi.fn(async () => undefined),
  syncSubscriptionFromBackend: vi.fn(async () => undefined),
}));

vi.mock('@/services/subscriptionService', () => ({
  ensureUserSettings: h.ensureUserSettings,
  syncSubscriptionFromBackend: h.syncSubscriptionFromBackend,
}));
vi.mock('@/services/defaultData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/defaultData')>()),
  seedDefaultFolders: h.seedDefaultFolders,
}));

import { DEFAULT_USER_SETTINGS } from '@/schema/userSettingsData';
import { type ProvisionContext, provision } from './provision';

const create = vi.fn(async () => undefined);
const update = vi.fn(async () => undefined);

function store({ tier, folders = 0 }: { tier?: string; folders?: number } = {}): RowboatDb {
  const tables: Record<string, unknown[]> = {
    user_settings: tier === undefined ? [] : [{ id: 'u1', subscription_tier: tier }],
    folder: Array.from({ length: folders }, () => ({})),
  };
  return {
    create,
    update,
    table: (name: string) => ({
      filter: (keep: (r: unknown) => boolean) => ({
        toArray: async () => (tables[name] ?? []).filter(keep),
      }),
      count: async () => (tables[name] ?? []).length,
    }),
  } as unknown as RowboatDb;
}

function ctx(over: Partial<ProvisionContext>): ProvisionContext {
  return {
    graph: {} as ProvisionContext['graph'],
    db: store(),
    identity: ANON_IDENTITY,
    author: null,
    ...over,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('provision', () => {
  it('writes only the keys of the anonymous settings row and seeds nothing', async () => {
    await provision(ctx({}));

    expect(create.mock.calls).toEqual([
      ['user_settings', { id: ANON_IDENTITY, owner_group_id: ANON_IDENTITY }],
    ]);
    expect(h.ensureUserSettings).not.toHaveBeenCalled();
    expect(h.seedDefaultFolders).not.toHaveBeenCalled();
  });

  it('seeds Quick Errands for a signed-in account that never held a folder', async () => {
    await provision(ctx({ identity: 'u1', author: 'u1' }));

    expect(h.ensureUserSettings).toHaveBeenCalledWith({}, 'u1', 'u1');
    expect(h.seedDefaultFolders).toHaveBeenCalledWith({}, 'u1', false);
    expect(h.syncSubscriptionFromBackend).toHaveBeenCalled();
  });

  it('leaves an anonymous settings row that exists alone', async () => {
    await provision(ctx({ db: store({ tier: '' }) }));

    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('fills in the defaults of a claimed row the account had no settings for', async () => {
    await provision(ctx({ identity: 'u1', author: 'u1', db: store({ tier: '' }) }));

    expect(update.mock.calls).toEqual([['user_settings', 'u1', DEFAULT_USER_SETTINGS]]);
    expect(h.ensureUserSettings).not.toHaveBeenCalled();
  });

  it('leaves an account with settings and folders alone', async () => {
    const db = store({ tier: 'plus', folders: 2 });
    await provision(ctx({ identity: 'u1', author: 'u1', db }));

    expect(update).not.toHaveBeenCalled();
    expect(h.ensureUserSettings).not.toHaveBeenCalled();
    expect(h.seedDefaultFolders).not.toHaveBeenCalled();
  });
});
