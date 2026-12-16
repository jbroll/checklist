import { SharingError } from '@jbroll/rowboat-sharing-react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FolderRow } from '@/schema/folder';
import { makeFolderRow } from '@/test/folderRow';
import { makeGraph, setActiveGraph, setFolderRoles, setSyncStatus } from '@/test/rowboat';

const mockCreateInvite = vi.fn();
const mockGetCollaborators = vi.fn();
const mockGetPendingInvites = vi.fn();
const mockRemoveCollaborator = vi.fn();
const mockRevokeInvite = vi.fn();
const mockGetUserMemberships = vi.fn();
const mockGetGroupRole = vi.fn();
const mockGetAccessBelow = vi.fn();

// Only the fetch layer is faked; the real useShareManager drives the dialog.
vi.mock('@jbroll/rowboat-sharing-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@jbroll/rowboat-sharing-react')>()),
  useSharing: () => ({
    createInvite: mockCreateInvite,
    validateInvite: vi.fn(),
    acceptInvite: vi.fn(),
    getPendingInvites: mockGetPendingInvites,
    revokeInvite: mockRevokeInvite,
    getCollaborators: mockGetCollaborators,
    removeCollaborator: mockRemoveCollaborator,
    getUserMemberships: mockGetUserMemberships,
    getGroupRole: mockGetGroupRole,
    getAccessBelow: mockGetAccessBelow,
    isLoading: false,
    error: null,
  }),
}));

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

import { inviteTargetName, ShareDialog } from '../ShareDialog';

const folder = { id: 'folder-1', owner_group_id: 'grp_zTest', name: 'Groceries' } as FolderRow;

function enterRecipient(value: string) {
  fireEvent.change(screen.getByPlaceholderText(/colleague@example.com/i), {
    target: { value },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateInvite.mockResolvedValue({
    token: 'tok',
    shareUrl: 'https://app/invite/tok',
    emailSent: true,
  });
  mockGetCollaborators.mockResolvedValue([]);
  mockGetPendingInvites.mockResolvedValue([]);
  mockRemoveCollaborator.mockResolvedValue(undefined);
  mockRevokeInvite.mockResolvedValue(undefined);
  mockGetUserMemberships.mockResolvedValue([{ groupId: 'grp_zTest', role: 'admin' }]);
  mockGetGroupRole.mockResolvedValue({ role: 'admin', isAdmin: true });
  mockGetAccessBelow.mockResolvedValue({ grants: [], invites: [] });
  setActiveGraph(
    makeGraph({
      folder: [
        makeFolderRow({
          id: 'kitchen',
          name: 'Kitchen',
          owner_group_id: 'grp_kitchen',
          parent_id: 'folder-1',
        }),
      ],
    }),
  );
  setFolderRoles({ 'folder-1': { role: 'admin', isOwner: true, lost: false } });
  setSyncStatus({ lastGoodAt: null });
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});

afterEach(() => {
  (global as any).confirm = undefined;
});

describe('ShareDialog', () => {
  it('renders dialog title and invite input when open', async () => {
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(screen.getByText(/Share "Groceries"/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/colleague@example.com/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/No collaborators yet/)).toBeInTheDocument());
  });

  it('does not render or load anything when closed', () => {
    render(<ShareDialog open={false} onOpenChange={() => {}} folder={folder} />);
    expect(screen.queryByText(/Share "Groceries"/)).not.toBeInTheDocument();
    expect(mockGetCollaborators).not.toHaveBeenCalled();
  });

  it('loads collaborators and pending invites when opened', async () => {
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => {
      expect(mockGetCollaborators).toHaveBeenCalledWith('grp_zTest');
      expect(mockGetPendingInvites).toHaveBeenCalledWith('grp_zTest');
    });
  });

  it('invites with the folder scope group, role, expiry, and the folder name', async () => {
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    enterRecipient('r@example.com');
    fireEvent.click(screen.getByRole('button', { name: /email invite/i }));
    await waitFor(() => expect(mockCreateInvite).toHaveBeenCalled());
    expect(mockCreateInvite).toHaveBeenCalledWith('grp_zTest', 'r@example.com', 'writer', {
      sendEmail: true,
      expiresInDays: 7,
      targetName: 'Groceries',
    });
  });

  it('copy link sends sendEmail=false', async () => {
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    enterRecipient('r@example.com');
    fireEvent.click(screen.getByRole('button', { name: /copy link/i }));
    await waitFor(() => expect(mockCreateInvite).toHaveBeenCalled());
    expect(mockCreateInvite.mock.calls[0][3]).toMatchObject({ sendEmail: false });
  });

  it('shows the success message and share link after an email invite', async () => {
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    enterRecipient('test@example.com');
    fireEvent.click(screen.getByRole('button', { name: /email invite/i }));
    await waitFor(() => {
      expect(screen.getByText(/Invite emailed to test@example.com/)).toBeInTheDocument();
    });
    expect(screen.getByDisplayValue('https://app/invite/tok')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/colleague@example.com/i)).toHaveValue('');
  });

  it.each([
    ['forbidden', 403, /^Only an admin of this list can share it\. \(forbidden\)$/],
    ['invalid_role', 400, /^Something went wrong\. Please try again\. \(invalid_role\)$/],
    [null, 401, /^Something went wrong\. Please try again\. \(401\)$/],
  ])('shows the message and code for a %s failure, not the server text', async (code, status, text) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new SharingError('raw server text', status, code);
    mockCreateInvite.mockRejectedValue(failure);
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    enterRecipient('r@example.com');
    fireEvent.click(screen.getByRole('button', { name: /email invite/i }));
    await waitFor(() => expect(screen.getByText(text)).toBeInTheDocument());
    expect(consoleError).toHaveBeenCalledWith('[sharing] share dialog:', failure);
    consoleError.mockRestore();
    expect(screen.queryByText(/raw server text/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Invite emailed/)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/colleague@example.com/i)).toHaveValue('r@example.com');
  });

  it('renders collaborators after load', async () => {
    mockGetCollaborators.mockResolvedValue([
      {
        accountId: 'acc_u1',
        email: 'alice@example.com',
        name: 'Alice',
        role: 'writer',
        deleted: false,
      },
    ]);
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => expect(screen.getByText(/Collaborators \(1\)/)).toBeInTheDocument());
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('names a nameless member by email and a deleted account by its id, both removable', async () => {
    (global as any).confirm = vi.fn().mockReturnValue(true);
    mockGetCollaborators.mockResolvedValue([
      { accountId: 'acc_u2', role: 'reader', deleted: false, email: 'bob@example.com', name: null },
      { accountId: 'acc_gone', role: 'writer', deleted: true },
    ]);
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => expect(screen.getByText(/Collaborators \(2\)/)).toBeInTheDocument());
    expect(screen.getByText('bob@example.com')).toBeInTheDocument();
    expect(screen.getByText('Deleted account (acc_gone)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Deleted account (acc_gone)' }));
    await waitFor(() =>
      expect(mockRemoveCollaborator).toHaveBeenCalledWith('grp_zTest', 'acc_gone'),
    );
  });

  it('removes a collaborator after confirm', async () => {
    (global as any).confirm = vi.fn().mockReturnValue(true);
    mockGetCollaborators.mockResolvedValue([
      {
        accountId: 'acc_u1',
        email: 'alice@example.com',
        name: 'Alice',
        role: 'writer',
        deleted: false,
      },
    ]);
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => expect(screen.getByText('Alice')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Remove Alice/i }));
    await waitFor(() => expect(mockRemoveCollaborator).toHaveBeenCalledWith('grp_zTest', 'acc_u1'));
  });

  it('does not remove a collaborator when confirm is declined', async () => {
    (global as any).confirm = vi.fn().mockReturnValue(false);
    mockGetCollaborators.mockResolvedValue([
      {
        accountId: 'acc_u1',
        email: 'alice@example.com',
        name: 'Alice',
        role: 'writer',
        deleted: false,
      },
    ]);
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => expect(screen.getByText('Alice')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Remove Alice/i }));
    expect(mockRemoveCollaborator).not.toHaveBeenCalled();
  });

  it('renders pending invites and revokes on click', async () => {
    (global as any).confirm = vi.fn().mockReturnValue(true);
    mockGetPendingInvites.mockResolvedValue([
      {
        token: 'test-token',
        recipientEmail: 'invited@example.com',
        role: 'writer',
        appRole: null,
        createdAt: Date.now(),
        expiresAt: Date.now() + 7 * 86400_000,
      },
    ]);
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => expect(screen.getByText('invited@example.com')).toBeInTheDocument());
    expect(screen.getByText(/Pending Invites \(1\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Revoke invite/i }));
    await waitFor(() => expect(mockRevokeInvite).toHaveBeenCalledWith('test-token'));
  });
});

const grant = (extra: Record<string, unknown>) => ({
  accountId: 'acc_bo',
  email: 'bo@example.com',
  name: 'Bo',
  role: 'reader',
  deleted: false,
  group: 'grp_kitchen',
  removed: false,
  ...extra,
});

const pendingInvite = (extra: Record<string, unknown>) => ({
  token: 'tk-deep',
  recipientEmail: 'cy@example.com',
  role: 'writer',
  appRole: null,
  createdAt: 1,
  expiresAt: 2,
  group: 'grp_kitchen',
  ...extra,
});

describe('ShareDialog access on folders below', () => {
  it('lists grants and invites on a folder below, under its name', async () => {
    mockGetAccessBelow.mockResolvedValue({
      grants: [grant({})],
      invites: [pendingInvite({})],
    });
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    const section = await screen.findByRole('region', { name: 'Kitchen' });
    expect(section).toHaveTextContent('Bo');
    expect(section).toHaveTextContent('cy@example.com');
  });

  it('does not list again what is on this folder itself', async () => {
    mockGetAccessBelow.mockResolvedValue({
      grants: [grant({ group: 'grp_zTest', accountId: 'acc_u1', name: 'Alice' })],
      invites: [],
    });
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => expect(mockGetAccessBelow).toHaveBeenCalled());
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
  });

  it('removes a grant on a deeper folder with that folder group', async () => {
    (global as any).confirm = vi.fn().mockReturnValue(true);
    mockGetAccessBelow.mockResolvedValue({ grants: [grant({})], invites: [] });
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Bo' }));
    await waitFor(() =>
      expect(mockRemoveCollaborator).toHaveBeenCalledWith('grp_kitchen', 'acc_bo'),
    );
  });

  it('revokes an invite on a deeper folder', async () => {
    (global as any).confirm = vi.fn().mockReturnValue(true);
    mockGetAccessBelow.mockResolvedValue({ grants: [], invites: [pendingInvite({})] });
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Revoke invite for cy@example.com' }),
    );
    await waitFor(() => expect(mockRevokeInvite).toHaveBeenCalledWith('tk-deep'));
  });

  it('shows a grant on a deleted folder as such, with Remove', async () => {
    mockGetAccessBelow.mockResolvedValue({
      grants: [grant({ group: 'grp_gone', removed: true })],
      invites: [],
    });
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    const section = await screen.findByRole('region', { name: 'Deleted folder' });
    expect(section).toHaveTextContent('Bo');
    expect(screen.getByRole('button', { name: 'Remove Bo' })).toBeInTheDocument();
  });

  it('offers no Remove on an account root group, which the server refuses', async () => {
    mockGetAccessBelow.mockResolvedValue({
      grants: [grant({ accountId: 'acc_root', name: 'Ann', group: 'acc_root' })],
      invites: [],
    });
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByText('Ann')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Ann' })).not.toBeInTheDocument();
  });

  it('says the list could not be loaded, not that nobody has access', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setFolderRoles({ 'folder-1': { role: 'admin', isOwner: false, lost: false } });
    mockGetAccessBelow.mockRejectedValue(new Error('boom'));
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(
      await screen.findByText(/couldn't load who has access to the folders below/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/nobody|no one/i)).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('shows nothing about folders below when there is no access on any', async () => {
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => expect(screen.getByText(/No collaborators yet/)).toBeInTheDocument());
    expect(screen.queryByText(/folders below/i)).not.toBeInTheDocument();
  });
});

describe('ShareDialog on a folder not yet saved', () => {
  const notYetAdmin = () => {
    mockGetGroupRole.mockResolvedValue({ role: null, isAdmin: false });
    mockGetCollaborators.mockRejectedValue(new SharingError('requires access', 403, 'forbidden'));
  };

  it('says it is saving, and offers no invite and no admin error', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    notYetAdmin();
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByText(/Saving this folder/)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/colleague@example.com/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Only an admin/)).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('says so when the device is offline', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    notYetAdmin();
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByText(/offline/i)).toBeInTheDocument();
    online.mockRestore();
    consoleError.mockRestore();
  });

  it('becomes shareable after the next good sync round, without reopening', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    notYetAdmin();
    const { rerender } = render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await screen.findByText(/Saving this folder/);

    mockGetGroupRole.mockResolvedValue({ role: 'admin', isAdmin: true });
    mockGetCollaborators.mockResolvedValue([]);
    setSyncStatus({ lastGoodAt: 1000 });
    rerender(<ShareDialog open onOpenChange={() => {}} folder={folder} />);

    expect(await screen.findByPlaceholderText(/colleague@example.com/i)).toBeInTheDocument();
    expect(screen.queryByText(/Saving this folder/)).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('shows the error of a failed request for the owner, and what did load', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetCollaborators.mockResolvedValue([
      {
        accountId: 'acc_u1',
        email: 'alice@example.com',
        name: 'Alice',
        role: 'writer',
        deleted: false,
      },
    ]);
    mockGetAccessBelow.mockRejectedValue(new SharingError('boom', 502, null));
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByText(/Something went wrong/)).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.queryByText(/Saving this folder/)).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('shows the error when the collaborators request fails for the owner', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetCollaborators.mockRejectedValue(new SharingError('down', 503, null));
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByText(/Something went wrong/)).toBeInTheDocument();
    expect(screen.getByText("Couldn't load everyone who has access.")).toBeInTheDocument();
    expect(screen.queryByText(/No collaborators yet/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Saving this folder/)).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('does not say that nobody has access while an invite is sent after a failed load', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetCollaborators.mockRejectedValueOnce(new SharingError('down', 503, null));
    const sent = Promise.withResolvers<unknown>();
    mockCreateInvite.mockReturnValue(sent.promise);
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByText("Couldn't load everyone who has access.")).toBeInTheDocument();

    enterRecipient('r@example.com');
    fireEvent.click(screen.getByRole('button', { name: /email/i }));
    await waitFor(() => expect(mockCreateInvite).toHaveBeenCalled());
    expect(screen.queryByText(/Something went wrong/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No collaborators yet/)).not.toBeInTheDocument();
    expect(screen.getByText("Couldn't load everyone who has access.")).toBeInTheDocument();

    sent.resolve({ token: 'tok', shareUrl: 'https://app/invite/tok', emailSent: true });
    expect(await screen.findByText(/No collaborators yet/)).toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('says there are no collaborators when only the invite failed', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetGroupRole.mockResolvedValue({ role: 'writer', isAdmin: false });
    mockGetCollaborators.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([]), 5)),
    );
    mockCreateInvite.mockRejectedValue(new SharingError('down', 503, null));
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByText(/No collaborators yet/)).toBeInTheDocument();
    enterRecipient('r@example.com');
    fireEvent.click(screen.getByRole('button', { name: /email/i }));
    expect(await screen.findByText(/Something went wrong/)).toBeInTheDocument();
    expect(await screen.findByText(/No collaborators yet/)).toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('shows the collaborators of a non-admin owner view without a failure notice', async () => {
    mockGetGroupRole.mockResolvedValue({ role: 'writer', isAdmin: false });
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByText(/No collaborators yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Saving this folder/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument();
  });

  it('says it is offline for a network failure, and recovers on the next good round', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetCollaborators.mockRejectedValue(new TypeError('Failed to fetch'));
    const { rerender } = render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByText(/offline/i)).toBeInTheDocument();
    expect(screen.queryByText(/No collaborators yet/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Something went wrong/)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/colleague@example.com/i)).not.toBeInTheDocument();

    mockGetCollaborators.mockResolvedValue([]);
    setSyncStatus({ lastGoodAt: 1000 });
    rerender(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    expect(await screen.findByPlaceholderText(/colleague@example.com/i)).toBeInTheDocument();
    expect(screen.queryByText(/offline/i)).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('keeps the saving notice while the reload is in flight', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    notYetAdmin();
    const { rerender } = render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await screen.findByText(/Saving this folder/);

    mockGetCollaborators.mockReturnValue(new Promise(() => {}));
    setSyncStatus({ lastGoodAt: 1000 });
    rerender(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => expect(mockGetCollaborators).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/Saving this folder/)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/colleague@example.com/i)).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('does not say saving to someone who is not the owner', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setFolderRoles({ 'folder-1': { role: 'admin', isOwner: false, lost: false } });
    notYetAdmin();
    render(<ShareDialog open onOpenChange={() => {}} folder={folder} />);
    await waitFor(() => expect(mockGetCollaborators).toHaveBeenCalled());
    expect(screen.queryByText(/Saving this folder/)).not.toBeInTheDocument();
    consoleError.mockRestore();
  });
});

describe('inviteTargetName', () => {
  it('keeps a short one-line name', () => {
    expect(inviteTargetName('Groceries')).toBe('Groceries');
  });

  it('folds line breaks and runs of whitespace into single spaces', () => {
    expect(inviteTargetName('  Lake\r\nHouse\t list  ')).toBe('Lake House list');
  });

  it('truncates to 200 characters', () => {
    expect(inviteTargetName('x'.repeat(250))).toHaveLength(200);
  });

  it('does not split a surrogate pair at the cut', () => {
    const name = `${'x'.repeat(199)}🛒`;
    expect(inviteTargetName(name)).toBe('x'.repeat(199));
  });

  it('omits a blank name', () => {
    expect(inviteTargetName(' \n ')).toBeUndefined();
  });
});
