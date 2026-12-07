import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const helpers = vi.hoisted(() => ({
  loadMergeState: vi.fn(),
  clearMergeState: vi.fn(),
  saveMergeState: vi.fn(),
  startMerge: vi.fn(),
  prepareMerge: vi.fn().mockResolvedValue(undefined),
  mergeInfo: vi.fn(),
  finalizeMerge: vi.fn().mockResolvedValue(undefined),
}));

let mockAuthor: string | null = 'user-target';
let mockSessionPending = false;

vi.mock('@/lib/account-merge', () => helpers);
const signInEmail = vi.hoisted(() => vi.fn());
const signInWithEmailLink = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth-client', () => ({
  betterAuthClient: { signOut: vi.fn(), signIn: { social: vi.fn(), email: signInEmail } },
}));
vi.mock('@jbroll/rowboat-auth-betterauth-react', () => ({
  emailSignInAvailable: () => Promise.resolve(true),
  signInWithEmailLink,
}));
vi.mock('@/rowboat', () => ({
  useAuthor: () => mockAuthor,
  useSession: () => ({ isPending: mockSessionPending }),
}));

import MergeAccountFlow from '../MergeAccountFlow';

afterEach(() => {
  vi.clearAllMocks();
  mockAuthor = 'user-target';
  mockSessionPending = false;
  window.history.replaceState({}, '', '/');
});

describe('MergeAccountFlow confirm gate', () => {
  it('shows source email and requires confirm before finalize', async () => {
    window.history.replaceState({}, '', '/?merge=n1');
    helpers.loadMergeState.mockReturnValue({ nonce: 'n1', phase: 'awaiting-target' });
    helpers.mergeInfo.mockResolvedValue({
      state: 'prepared',
      sourceUserId: 'src-1',
      sourceEmail: 's@x.com',
    });

    render(<MergeAccountFlow />);

    expect(await screen.findByText(/s@x\.com/)).toBeInTheDocument();
    expect(helpers.finalizeMerge).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /confirm|combine|finish/i }));

    await waitFor(() => expect(helpers.finalizeMerge).toHaveBeenCalledWith('n1', 'src-1'));
    expect(helpers.clearMergeState).toHaveBeenCalled();
    expect(await screen.findByText(/merged|complete|success/i)).toBeInTheDocument();
  });

  it('shows a generic label when sourceEmail is null', async () => {
    window.history.replaceState({}, '', '/?merge=n2');
    helpers.loadMergeState.mockReturnValue({ nonce: 'n2', phase: 'awaiting-target' });
    helpers.mergeInfo.mockResolvedValue({
      state: 'prepared',
      sourceUserId: 'src-2',
      sourceEmail: null,
    });

    render(<MergeAccountFlow />);

    expect(
      await screen.findByRole('button', { name: /confirm|combine|finish/i }),
    ).toBeInTheDocument();
    expect(helpers.finalizeMerge).not.toHaveBeenCalled();
  });

  it('shows an error instead of a confirm when no source account has prepared', async () => {
    window.history.replaceState({}, '', '/?merge=n5');
    helpers.loadMergeState.mockReturnValue({ nonce: 'n5', phase: 'awaiting-target' });
    helpers.mergeInfo.mockResolvedValue({
      state: 'started',
      sourceUserId: null,
      sourceEmail: null,
    });

    render(<MergeAccountFlow />);

    expect(await screen.findByText(/other account has not been signed in/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm|combine|finish/i })).toBeNull();
    expect(helpers.finalizeMerge).not.toHaveBeenCalled();
  });

  it('advances from awaiting-source to awaiting-target after prepareMerge', async () => {
    window.history.replaceState({}, '', '/?merge=n3');
    helpers.loadMergeState.mockReturnValue({ nonce: 'n3', phase: 'awaiting-source' });

    render(<MergeAccountFlow />);

    await waitFor(() => expect(helpers.prepareMerge).toHaveBeenCalledWith('n3'));
    expect(helpers.saveMergeState).toHaveBeenCalledWith({ nonce: 'n3', phase: 'awaiting-target' });
    expect(await screen.findByText(/sign back into your main account/i)).toBeInTheDocument();
  });

  it.each([
    ['awaiting-source', /sign in as the other account/i],
    ['awaiting-target', /sign back into your main account/i],
  ])('signed out at phase %s (the reload after sign-out), shows that sign-in prompt', async (phase, heading) => {
    window.history.replaceState({}, '', '/?merge=start');
    helpers.loadMergeState.mockReturnValue({ nonce: 'n6', phase });
    mockAuthor = null;

    render(<MergeAccountFlow />);

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(helpers.prepareMerge).not.toHaveBeenCalled();
    expect(helpers.mergeInfo).not.toHaveBeenCalled();
  });

  it('shows the error screen when a step throws', async () => {
    window.history.replaceState({}, '', '/?merge=n4');
    helpers.loadMergeState.mockReturnValue({ nonce: 'n4', phase: 'awaiting-target' });
    helpers.mergeInfo.mockRejectedValue(new Error('accounts already merged'));

    render(<MergeAccountFlow />);

    expect(await screen.findByText(/accounts already merged/i)).toBeInTheDocument();
    expect(helpers.finalizeMerge).not.toHaveBeenCalled();
  });

  it('shows the entry screen (fresh start) when no saved merge state exists, even with a stale merge param in the URL', async () => {
    window.history.replaceState({}, '', '/?merge=start');
    helpers.loadMergeState.mockReturnValue(null);

    render(<MergeAccountFlow />);

    expect(await screen.findByTestId('merge-start')).toBeInTheDocument();
    expect(helpers.mergeInfo).not.toHaveBeenCalled();
    expect(helpers.finalizeMerge).not.toHaveBeenCalled();
    expect(helpers.prepareMerge).not.toHaveBeenCalled();
  });

  describe('login screen', () => {
    async function showLogin() {
      window.history.replaceState({}, '', '/?merge=n3');
      helpers.loadMergeState.mockReturnValue({ nonce: 'n3', phase: 'awaiting-source' });
      render(<MergeAccountFlow />);
      await screen.findByText(/sign back into your main account/i);
    }

    it('signs in by email link back into the merge', async () => {
      await showLogin();
      await userEvent.click(await screen.findByRole('button', { name: 'Sign in with email' }));
      expect(signInWithEmailLink).toHaveBeenCalledWith(
        `${window.location.origin}/?merge=n3`,
        undefined,
      );
    });

    it('asks to check email when the password sign-in is not verified', async () => {
      await showLogin();
      signInEmail.mockResolvedValue({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'x' } });
      await userEvent.type(screen.getByTestId('merge-login-email'), 'a@b.co');
      await userEvent.type(screen.getByTestId('merge-login-password'), 'secret123');
      await userEvent.keyboard('{Enter}');
      expect(
        await screen.findByText('Check your email to verify your address'),
      ).toBeInTheDocument();
    });
  });
});
