import type { RowboatDb } from '@jbroll/rowboat-client';
import type { RelationalGraph } from '@jbroll/rowboat-schema';
import type { schema } from '@/schema/folder';
import { DEFAULT_USER_SETTINGS, lacksDefaults } from '@/schema/userSettingsData';
import { seedDefaultFolders, shouldSeedDefaultFolders } from '@/services/defaultData';
import { ensureUserSettings, syncSubscriptionFromBackend } from '@/services/subscriptionService';
import type { UserSettingsRow } from '../../shared/schema.js';

export interface ProvisionContext {
  graph: RelationalGraph<typeof schema>;
  db: RowboatDb;
  identity: string;
  author: string | null;
}

// Reads the persisted store, not the graph, whose snapshot may not have loaded yet.
export async function provision({ graph, db, identity, author }: ProvisionContext): Promise<void> {
  const [settings] = (await db
    .table('user_settings')
    .filter((r) => !r.__deleted)
    .toArray()) as unknown as UserSettingsRow[];
  // The id and group are the identity: a signed-in user's root group is user.id.
  if (!author) {
    // Keys only. Sign-in pushes every column written here over the account's saved settings.
    if (!settings) await db.create('user_settings', { id: identity, owner_group_id: identity });
  } else if (!settings) {
    await ensureUserSettings(graph, identity, identity);
  } else if (lacksDefaults(settings)) {
    // A new account's row, claimed from a signed-out one. A round has pulled by now, so the account
    // has no settings of its own for these to replace.
    await db.update('user_settings', settings.id, DEFAULT_USER_SETTINGS);
  }

  // Counts tombstones too, so a user who deleted every list is not re-seeded.
  const totalFolderCount = await db.table('folder').count();
  if (shouldSeedDefaultFolders({ isAnonymous: !author, totalFolderCount })) {
    await seedDefaultFolders(graph, identity, !author);
  }

  if (author) {
    void syncSubscriptionFromBackend(graph).catch((err) => {
      console.error('[rowboat] subscription re-sync failed:', err);
    });
  }
}
