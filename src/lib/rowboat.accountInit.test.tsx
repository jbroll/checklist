import { ANON_IDENTITY } from '@jbroll/rowboat-client';
import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const create = vi.fn(async () => undefined);
  const graph = { user_settings: { all: () => [], create } };
  let isReady = false;
  const query = (rows: unknown[]) => ({
    filter: () => ({ toArray: async () => rows }),
    count: async () => rows.length,
  });
  const db = {
    ready: async () => {
      await Promise.resolve();
      isReady = true;
    },
    table: () => {
      if (!isReady) throw new Error('StoreNotReadyError');
      return query([]);
    },
    close: () => undefined,
  };
  return {
    create,
    graph,
    db,
    reset: () => {
      isReady = false;
    },
  };
});

vi.mock('@jbroll/rowboat-auth-betterauth-react', () => ({
  useAuthor: () => null,
  useSession: () => ({ isPending: false }),
  useAnonClaim: () => ({ claiming: false, blockedByOtherTab: null, retry: () => undefined }),
}));
vi.mock('@jbroll/rowboat-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@jbroll/rowboat-client')>()),
  buildRowboatDb: () => h.db,
  syncWithServer: vi.fn(),
}));
vi.mock('@jbroll/rowboat-react', () => ({
  useRowboat: () => h.graph,
  useSelect: () => [],
}));
vi.mock('@/lib/anonStoreHold', () => ({
  holdAnonStore: async () => undefined,
  releaseAnonStore: () => undefined,
}));

import { RowboatProvider } from './rowboat';

afterEach(() => {
  h.reset();
  h.create.mockClear();
});

describe('account-init for an anonymous identity', () => {
  it('writes the user_settings row on a store whose table() throws until ready() resolves', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<RowboatProvider>{null}</RowboatProvider>);

    await waitFor(() => expect(h.create).toHaveBeenCalledTimes(1));
    expect(h.create).toHaveBeenCalledWith(
      expect.objectContaining({ id: ANON_IDENTITY, owner_group_id: ANON_IDENTITY }),
    );
  });
});
