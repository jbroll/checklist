import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@jbroll/rowboat-auth-betterauth-react', () => ({
  emailSignInAvailable: () => Promise.resolve(true),
  signInWithEmailLink: vi.fn(),
}));
vi.mock('../EmailAuthDialog', () => ({ EmailAuthDialog: () => null }));

import { SignInDialog } from '../SignInDialog';

describe('SignInDialog', () => {
  it('offers password and email sign-in', async () => {
    render(
      <SignInDialog open onOpenChange={vi.fn()} onGoogleSignIn={vi.fn()} onAppleSignIn={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: 'Sign in with password' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Sign in with email' })).toBeInTheDocument();
    expect(screen.queryByText('Continue with Email')).toBeNull();
  });
});
