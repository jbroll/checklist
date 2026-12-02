import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

const signInEmail = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth-client', () => ({ betterAuthClient: { signIn: { email: signInEmail } } }));

import { EmailAuthDialog } from '../EmailAuthDialog';

describe('EmailAuthDialog sign-in', () => {
  it('is titled for password sign-in', () => {
    render(<EmailAuthDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByText('Sign In with Password')).toBeInTheDocument();
  });

  it('asks to check email when the address is not verified', async () => {
    signInEmail.mockResolvedValue({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'x' } });
    render(<EmailAuthDialog open onOpenChange={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret123');
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('Check your email to verify your address')).toBeInTheDocument();
  });
});
