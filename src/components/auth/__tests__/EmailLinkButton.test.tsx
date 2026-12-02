import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  emailSignInAvailable: vi.fn(),
  signInWithEmailLink: vi.fn(),
  isNativePlatform: vi.fn(),
}));

vi.mock('@jbroll/rowboat-auth-betterauth-react', () => ({
  emailSignInAvailable: mocks.emailSignInAvailable,
  signInWithEmailLink: mocks.signInWithEmailLink,
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: mocks.isNativePlatform } }));

import { EmailLinkButton } from '../EmailLinkButton';

beforeEach(() => {
  mocks.emailSignInAvailable.mockResolvedValue(true);
  mocks.isNativePlatform.mockReturnValue(false);
});
afterEach(() => vi.clearAllMocks());

describe('EmailLinkButton', () => {
  it('calls signInWithEmailLink with the callback URLs on click', async () => {
    render(<EmailLinkButton callbackURL="https://x/cb" errorCallbackURL="https://x/err" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in with email' }));
    expect(mocks.signInWithEmailLink).toHaveBeenCalledWith('https://x/cb', 'https://x/err');
  });

  it('is absent when email sign-in is unavailable', async () => {
    mocks.emailSignInAvailable.mockResolvedValue(false);
    render(<EmailLinkButton callbackURL="https://x/cb" />);
    await Promise.resolve();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is absent in a native shell', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    render(<EmailLinkButton callbackURL="https://x/cb" />);
    await Promise.resolve();
    expect(screen.queryByRole('button')).toBeNull();
    expect(mocks.emailSignInAvailable).not.toHaveBeenCalled();
  });
});
