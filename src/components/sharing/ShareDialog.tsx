import {
  type AccessBelow,
  type Collaborator,
  SharingError,
  useShareManager,
  useSharing,
} from '@jbroll/rowboat-sharing-react';
import { Share2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useFolderRole, useRowboat, useSelect, useSyncStatus } from '@/rowboat';
import type { FolderRow } from '@/schema/folder';
import { logSharingError, withErrorCode } from './sharingErrorText';
import { useLoadOutcome } from './useLoadOutcome';

type Role = 'reader' | 'writer' | 'admin';

const ROLES: readonly Role[] = ['reader', 'writer', 'admin'];

const ROLE_LABELS: Record<Role, string> = {
  reader: 'Reader',
  writer: 'Writer',
  admin: 'Admin',
};

const ROLE_COLORS: Record<Role, { bg: string; text: string }> = {
  reader: { bg: 'bg-blue-100', text: 'text-blue-700' },
  writer: { bg: 'bg-green-100', text: 'text-green-700' },
  admin: { bg: 'bg-purple-100', text: 'text-purple-700' },
};

const MAX_TARGET_NAME_LENGTH = 200;

// The server rejects a targetName that is empty, over 200 UTF-16 units, or holds a line break.
export function inviteTargetName(name: string): string | undefined {
  let oneLine = name.replace(/\s+/g, ' ').trim().slice(0, MAX_TARGET_NAME_LENGTH);
  if (/[\uD800-\uDBFF]$/.test(oneLine)) oneLine = oneLine.slice(0, -1);
  return oneLine.trimEnd() || undefined;
}

// A deleted account keeps its membership until an admin removes it; a live one may have no
// display name.
function collaboratorName(c: Collaborator): string {
  return c.deleted ? `Deleted account (${c.accountId})` : (c.name ?? c.email);
}

function shareErrorMessage(err: Error): string {
  const code = err instanceof SharingError ? err.code : null;
  switch (code) {
    case 'forbidden':
      return withErrorCode('Only an admin of this list can share it.', err);
    default:
      return withErrorCode('Something went wrong. Please try again.', err);
  }
}

interface BelowGroup {
  group: string;
  label: string;
  grants: AccessBelow['grants'];
  invites: AccessBelow['invites'];
}

// What the server lists on the folders under this one, by the folder each is on.
function belowGroups(
  below: AccessBelow,
  here: string,
  names: Record<string, string>,
): BelowGroup[] {
  const groups = new Map<string, BelowGroup>();
  const at = (group: string, removed: boolean) => {
    const found = groups.get(group);
    if (found) return found;
    const label = removed ? 'Deleted folder' : (names[group] ?? 'Another folder');
    const created = { group, label, grants: [], invites: [] };
    groups.set(group, created);
    return created;
  };
  for (const grant of below.grants)
    if (grant.group !== here) at(grant.group, grant.removed).grants.push(grant);
  for (const invite of below.invites)
    if (invite.group !== here) at(invite.group, false).invites.push(invite);
  return [...groups.values()];
}

const sameNames = (a: Record<string, string>, b: Record<string, string>) =>
  JSON.stringify(a) === JSON.stringify(b);

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folder: FolderRow;
}

export function ShareDialog({ open, onOpenChange, folder }: ShareDialogProps) {
  const sharing = useSharing({
    apiBaseUrl: '/api/shares',
    fetchFn: (input, init) => fetch(input, { ...init, credentials: 'include' }),
  });
  // Every tree row mounts a closed dialog, so only an open one loads its group.
  const manager = useShareManager(open ? folder.owner_group_id : null, sharing);
  const {
    collaborators,
    pendingInvites,
    accessBelow,
    loading,
    error,
    lastShareUrl,
    invite,
    remove,
    revoke,
    reload,
  } = manager;

  const outcome = useLoadOutcome(open, manager);

  // The server makes a new folder's group with its first push. Until then it answers the owner's
  // collaborator list with 403 forbidden, which a failed request never does for someone with access.
  const isOwner = useFolderRole('folder', folder.id)?.isOwner === true;
  const unknownGroup =
    isOwner && error instanceof SharingError && error.status === 403 && error.code === 'forbidden';
  // A failed fetch has no status; offline, nothing loaded says anything about who has access.
  const unreachable = error !== null && (error instanceof TypeError || !navigator.onLine);
  const found =
    !open || accessBelow !== null ? null : unknownGroup ? 'saving' : unreachable ? 'offline' : null;
  // reload() clears the error first, so the notice stays until the reload settles.
  const held = useRef<typeof found>(null);
  const notice = found ?? (open && loading ? held.current : null);
  held.current = notice;
  const { lastGoodAt } = useSyncStatus();
  const noticeRef = useRef(notice);
  noticeRef.current = notice;
  useEffect(() => {
    if (noticeRef.current !== null && lastGoodAt !== null) void reload();
  }, [lastGoodAt, reload]);

  const g = useRowboat();
  const names = useSelect(
    () => Object.fromEntries(g.folder.all().map((n) => [n.$data.owner_group_id, n.$data.name])),
    sameNames,
  );
  const below = useMemo(
    () => (accessBelow ? belowGroups(accessBelow, folder.owner_group_id, names) : null),
    [accessBelow, folder.owner_group_id, names],
  );

  const [recipient, setRecipient] = useState('');
  const [role, setRole] = useState<Role>('writer');
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!open) {
      setSuccessMessage(null);
      setRecipient('');
    }
  }, [open]);

  const handleCreateInvite = useCallback(
    async (sendEmail: boolean) => {
      const trimmed = recipient.trim();
      if (!trimmed) return;

      setSuccessMessage(null);
      setIsCreating(true);
      const result = await invite(trimmed, role, {
        sendEmail,
        expiresInDays,
        targetName: inviteTargetName(folder.name),
      });
      setIsCreating(false);
      if (!result) return;
      setSuccessMessage(result.emailSent ? `Invite emailed to ${trimmed}` : 'Invite link ready');
      setRecipient('');
    },
    [recipient, role, expiresInDays, folder.name, invite],
  );

  const handleRemoveCollaborator = useCallback(
    async (accountId: string, group?: string) => {
      if (!confirm('Remove this collaborator? They will lose access to this folder.')) return;
      await remove(accountId, group);
    },
    [remove],
  );

  const handleRevokeInvite = useCallback(
    async (token: string, label: string) => {
      if (!confirm(`Revoke invite for ${label}? They will no longer be able to use this link.`))
        return;
      await revoke(token);
    },
    [revoke],
  );

  useEffect(() => logSharingError('share dialog', error), [error]);

  const formError = error && notice === null ? shareErrorMessage(error) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px] max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="h-5 w-5" />
            Share "{folder.name}"
          </DialogTitle>
        </DialogHeader>

        {notice !== null ? (
          <p className="flex-1 py-4 text-sm text-content-secondary">
            {notice === 'saving'
              ? `Saving this folder. You can share it once it is saved.${navigator.onLine ? '' : ' This device is offline, so it saves when it is back online.'}`
              : 'This device is offline. Sharing needs a connection, and will load again when it is back.'}
          </p>
        ) : (
          <div className="flex-1 overflow-y-auto py-4 space-y-6">
            <div className="space-y-3">
              <Input
                type="text"
                placeholder="colleague@example.com"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
              />

              <div className="flex items-center gap-3">
                <label htmlFor="share-role" className="text-sm text-content-secondary">
                  Permission
                </label>
                <select
                  id="share-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                  className="rounded-md border border-divider-tertiary bg-surface-elevated px-2 py-1.5 text-sm text-content-primary"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>

                <label htmlFor="share-expires" className="text-sm text-content-secondary">
                  Expires in
                </label>
                <select
                  id="share-expires"
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value))}
                  className="rounded-md border border-divider-tertiary bg-surface-elevated px-2 py-1.5 text-sm text-content-primary"
                >
                  {[1, 7, 14, 30].map((d) => (
                    <option key={d} value={d}>
                      {d} day{d === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
              </div>

              {formError && <p className="text-sm text-red-600">{formError}</p>}
              {successMessage && <p className="text-sm text-green-700">{successMessage}</p>}

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isCreating || !recipient.trim()}
                  onClick={() => void handleCreateInvite(false)}
                >
                  Copy link
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={isCreating || !recipient.trim()}
                  onClick={() => void handleCreateInvite(true)}
                >
                  Email invite
                </Button>
              </div>

              {lastShareUrl && (
                <div className="mt-2">
                  <p className="mb-1 text-xs text-content-secondary">
                    If they don't receive it, send them this link:
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={lastShareUrl}
                      className="min-w-0 flex-1 truncate rounded border border-divider-primary bg-surface-tertiary px-3 py-1.5 text-xs text-content-secondary"
                    />
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(lastShareUrl)}
                      className="rounded bg-interactive-hover px-3 py-1.5 text-xs font-medium text-content-primary hover:bg-divider-primary"
                    >
                      Copy
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-content-primary">
                Collaborators {collaborators.length > 0 && `(${collaborators.length})`}
              </p>
              {loading || outcome === 'none' ? (
                <p className="text-sm text-content-secondary">Loading...</p>
              ) : collaborators.length === 0 ? (
                <p className="text-sm text-content-secondary">
                  {outcome === 'failed'
                    ? "Couldn't load everyone who has access."
                    : 'No collaborators yet'}
                </p>
              ) : (
                <ul className="space-y-2">
                  {collaborators.map((c) => (
                    <li key={c.accountId} className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-content-primary">
                          {collaboratorName(c)}
                        </span>
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-xs ${ROLE_COLORS[c.role as Role]?.bg ?? 'bg-surface-tertiary'} ${ROLE_COLORS[c.role as Role]?.text ?? 'text-content-secondary'}`}
                        >
                          {ROLE_LABELS[c.role as Role] ?? c.role}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${collaboratorName(c)}`}
                        onClick={() => void handleRemoveCollaborator(c.accountId)}
                        className="shrink-0 text-sm text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {pendingInvites.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium text-content-primary">
                  Pending Invites ({pendingInvites.length})
                </p>
                <ul className="space-y-2">
                  {pendingInvites.map((inv) => (
                    <li key={inv.token} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm text-content-primary">
                        {inv.recipientEmail}
                      </span>
                      <button
                        type="button"
                        aria-label="Revoke invite"
                        onClick={() => void handleRevokeInvite(inv.token, inv.recipientEmail)}
                        className="shrink-0 text-sm text-red-600 hover:underline"
                      >
                        Revoke
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {below === null && !loading && error !== null && (
              <p className="text-sm text-content-secondary">
                Couldn't load who has access to the folders below.
              </p>
            )}
            {below?.map(({ group, label, grants, invites }) => (
              <section key={group} aria-label={label}>
                <p className="mb-2 text-sm font-medium text-content-primary">{label}</p>
                <ul className="space-y-2">
                  {grants.map((c) => (
                    <li key={c.accountId} className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-content-primary">
                          {collaboratorName(c)}
                        </span>
                        <span className="inline-block rounded bg-surface-tertiary px-1.5 py-0.5 text-xs text-content-secondary">
                          {ROLE_LABELS[c.role as Role] ?? c.role}
                        </span>
                      </div>
                      {c.accountId !== group && (
                        <button
                          type="button"
                          aria-label={`Remove ${collaboratorName(c)}`}
                          onClick={() => void handleRemoveCollaborator(c.accountId, group)}
                          className="shrink-0 text-sm text-red-600 hover:underline"
                        >
                          Remove
                        </button>
                      )}
                    </li>
                  ))}
                  {invites.map((inv) => (
                    <li key={inv.token} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm text-content-primary">
                        {inv.recipientEmail} (invited)
                      </span>
                      <button
                        type="button"
                        aria-label={`Revoke invite for ${inv.recipientEmail}`}
                        onClick={() => void handleRevokeInvite(inv.token, inv.recipientEmail)}
                        className="shrink-0 text-sm text-red-600 hover:underline"
                      >
                        Revoke
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        <div className="flex justify-end border-t border-divider-primary pt-4">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
