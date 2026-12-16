/**
 * Session-retention cleanup (rowboat): archives sessions older than the tier's
 * `session_retention_days` (-1 = unlimited), throttled once/24h via localStorage.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storageKey } from '@/lib/brand';
import { parseFolderRow } from '@/schema/folderData';
import { makeGraph } from '@/test/rowboat';
import { cleanupExpiredSessions, shouldRunCleanup } from './sessionCleanupService';
import * as subscriptionService from './subscriptionService';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_700_000_000_000;

const session = (id: string, createdAt: number) => ({
  id,
  itemStates: {},
  archived: false,
  categoryExpanded: {},
  viewMode: 'zone-in-hierarchy',
  selectedCount: 0,
  checkedCount: 0,
  remainingCount: 0,
  createdAt,
  lastActivityAt: createdAt,
});

const seed = (sessions: ReturnType<typeof session>[]) =>
  makeGraph({
    folder: [
      { id: 't1', type: 'template-folder', items: {}, sessions, default_items: {} } as never,
    ],
  });

const own = new Set(['t1']);

const sessionsOf = (g: ReturnType<typeof makeGraph>) => {
  const node = g.folder('t1');
  if (!node) throw new Error('template t1 not found');
  return parseFolderRow(node.$data).sessions;
};

describe('cleanupExpiredSessions', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
  });

  it('archives sessions older than the retention window, leaving fresh ones', async () => {
    vi.spyOn(subscriptionService, 'getSessionRetentionDays').mockReturnValue(30);
    const g = seed([session('old', NOW - 40 * DAY), session('fresh', NOW - 1 * DAY)]);

    const count = await cleanupExpiredSessions(g, own);

    expect(count).toBe(1);
    const byId = Object.fromEntries(sessionsOf(g).map((s) => [s.id, s.archived]));
    expect(byId.old).toBe(true);
    expect(byId.fresh).toBe(false);
  });

  it('leaves lists that are not in the person own trees alone', async () => {
    vi.spyOn(subscriptionService, 'getSessionRetentionDays').mockReturnValue(30);
    const old = [session('old', NOW - 40 * DAY)];
    const g = makeGraph({
      folder: ['own', 'asWriter', 'asReader'].map(
        (id) =>
          ({ id, type: 'template-folder', items: {}, sessions: old, default_items: {} }) as never,
      ),
    });

    const count = await cleanupExpiredSessions(g, new Set(['own']));

    expect(count).toBe(1);
    const archived = (id: string) => {
      const node = g.folder(id);
      if (!node) throw new Error(id);
      return parseFolderRow(node.$data).sessions[0].archived;
    };
    expect([archived('own'), archived('asWriter'), archived('asReader')]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('is a no-op under unlimited retention (-1)', async () => {
    vi.spyOn(subscriptionService, 'getSessionRetentionDays').mockReturnValue(-1);
    const g = seed([session('old', NOW - 999 * DAY)]);

    expect(await cleanupExpiredSessions(g, own)).toBe(0);
    expect(sessionsOf(g)[0].archived).toBe(false);
  });

  it('shouldRunCleanup throttles to once per 24h', () => {
    const key = storageKey('session_cleanup_last');
    expect(shouldRunCleanup()).toBe(true);
    localStorage.setItem(key, String(NOW - 1 * DAY - 1));
    expect(shouldRunCleanup()).toBe(true);
    localStorage.setItem(key, String(NOW - 1000));
    expect(shouldRunCleanup()).toBe(false);
  });
});
