import type { RowboatDb } from '@jbroll/rowboat-client';
import type { RelationalGraph } from '@jbroll/rowboat-schema';
import type { schema } from '@/schema/folder';
import { seedDefaultFolders, shouldSeedDefaultFolders } from '@/services/defaultData';
import { runCleanupIfNeeded } from '@/services/sessionCleanupService';
import { ensureUserSettings, syncSubscriptionFromBackend } from '@/services/subscriptionService';

export interface ProvisionContext {
  graph: RelationalGraph<typeof schema>;
  db: RowboatDb;
  identity: string;
  author: string | null;
  mintGroup: (requestKey: string, parentGroupId?: string) => Promise<string>;
}

// Reads the persisted store, not the graph, whose snapshot may not have loaded yet.
export async function provision({
  graph,
  db,
  identity,
  author,
  mintGroup,
}: ProvisionContext): Promise<void> {
  const settings = await db
    .table('user_settings')
    .filter((r) => !r.__deleted)
    .toArray();
  if (settings.length === 0) {
    // The id and group are the identity: a signed-in user's root group is user.id.
    await ensureUserSettings(graph, identity, identity);
  }

  // Counts tombstones too, so a user who deleted every list is not re-seeded.
  const totalFolderCount = await db.table('folder').count();
  if (shouldSeedDefaultFolders({ isAnonymous: !author, totalFolderCount })) {
    // A seed retried after a failure reuses the group its first mint made.
    await seedDefaultFolders(graph, await mintGroup(`seed:${identity}`), identity, !author);
  }

  if (author) {
    runCleanupIfNeeded(graph);
    void syncSubscriptionFromBackend(graph).catch((err) => {
      console.error('[rowboat] subscription re-sync failed:', err);
    });
  }
}
