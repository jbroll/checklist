import { createSyncedRowboat } from '@jbroll/rowboat-auth-betterauth-react';
import type { ReactNode } from 'react';
import { ClaimBlockedBanner } from '@/components/ClaimBlockedBanner';
import { schema } from '@/schema/folder';
import { SCHEMA_VERSION } from '../../shared/schemaVersion.js';
import { provision } from './provision';

// Written by provision:* (scripts/dev-rowboat.sh in dev, the deploy env in prod).
const syncBase = import.meta.env.VITE_ROWBOAT_SYNC_BASE;
if (!syncBase) {
  throw new Error('VITE_ROWBOAT_SYNC_BASE is required — run `npm run provision:local` for dev');
}

const rowboat = createSyncedRowboat({
  // Not `checklist`: that store holds folders from before they were a tree table, which can't migrate.
  app: 'checklist-folders',
  lastAuthorKey: 'checklist-last-author',
  schema,
  appVersion: SCHEMA_VERSION,
  syncBase,
  // An explicit base in prod and Capacitor; in dev the page origin, which Vite proxies to the backend.
  tokenUrl: `${import.meta.env.VITE_AUTH_URL ?? ''}/api/auth/token`,
  migrations: [],
  provision,
});

export const {
  useRowboat,
  useSelect,
  usePort,
  useAuthor,
  useFolderTree,
  useFolderRole,
  useUnplaced,
  useQuarantined,
  useRefusedTreeChanges,
  useDroppedChanges,
  useForgetRows,
  useSyncStatus,
  signOut,
} = rowboat;

function StoreUpgradeBlocked() {
  return (
    <div role="alert" className="p-6 text-center text-sm text-content-secondary">
      CheckList is open in another tab with an older version. Close that tab to finish updating.
    </div>
  );
}

export function RowboatProvider({ children }: { children: ReactNode }) {
  return (
    <rowboat.RowboatProvider
      renderBlocked={() => <StoreUpgradeBlocked />}
      renderClaimBlocked={(retry) => <ClaimBlockedBanner onRetry={retry} />}
    >
      {children}
    </rowboat.RowboatProvider>
  );
}
