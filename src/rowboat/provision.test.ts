import { ANON_IDENTITY, type RowboatDb } from '@jbroll/rowboat-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ensureUserSettings: vi.fn(async () => undefined),
  seedDefaultFolders: vi.fn(async () => undefined),
  runCleanupIfNeeded: vi.fn(),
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
vi.mock('@/services/sessionCleanupService', () => ({
  runCleanupIfNeeded: h.runCleanupIfNeeded,
}));

import { type ProvisionContext, provision } from './provision';

function store({ settings = 0, folders = 0 } = {}): RowboatDb {
  const rows = (n: number) => Array.from({ length: n }, () => ({ __deleted: false }));
  const tables: Record<string, unknown[]> = {
    user_settings: rows(settings),
    folder: rows(folders),
  };
  return {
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
    mintGroup: vi.fn(async () => 'minted'),
    ...over,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('provision', () => {
  it('writes the anonymous settings row and seeds nothing', async () => {
    await provision(ctx({}));

    expect(h.ensureUserSettings).toHaveBeenCalledWith({}, ANON_IDENTITY, ANON_IDENTITY);
    expect(h.seedDefaultFolders).not.toHaveBeenCalled();
    expect(h.runCleanupIfNeeded).not.toHaveBeenCalled();
  });

  it('seeds Quick Errands for a signed-in account that never held a folder', async () => {
    const mintGroup = vi.fn(async () => 'g1');
    await provision(ctx({ identity: 'u1', author: 'u1', mintGroup }));

    expect(h.ensureUserSettings).toHaveBeenCalledWith({}, 'u1', 'u1');
    expect(mintGroup).toHaveBeenCalledWith('seed:u1');
    expect(h.seedDefaultFolders).toHaveBeenCalledWith({}, 'g1', 'u1', false);
    expect(h.runCleanupIfNeeded).toHaveBeenCalled();
    expect(h.syncSubscriptionFromBackend).toHaveBeenCalled();
  });

  it('leaves an account with settings and folders alone', async () => {
    await provision(ctx({ identity: 'u1', author: 'u1', db: store({ settings: 1, folders: 2 }) }));

    expect(h.ensureUserSettings).not.toHaveBeenCalled();
    expect(h.seedDefaultFolders).not.toHaveBeenCalled();
  });
});
