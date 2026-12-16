import { UnsentWorkError } from '@jbroll/rowboat-client';
import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteFlow } from './DeleteFlow';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

const tooMuch = (count: number) => new UnsentWorkError('folder', 'f1', count);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function setup(run: (agreed: number) => Promise<void>, firstCount: number | null = 1) {
  const user = userEvent.setup({ delay: null });
  render(
    <DeleteFlow
      label="Delete"
      name="Delete Trip"
      firstCount={firstCount}
      question={(n) => `Delete Trip with ${n}?`}
      confirmName={(n) => `Delete Trip and ${n}`}
      run={run}
    />,
  );
  return user;
}

const confirm = () => screen.getByRole('button', { name: /^delete trip and/i });

describe('DeleteFlow', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('ignores a click right after the first question and runs after the delay', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const user = setup(run);
    await user.click(screen.getByRole('button', { name: 'Delete Trip' }));
    await user.click(confirm());
    expect(run).not.toHaveBeenCalled();
    await wait(1000);
    await user.click(confirm());
    expect(run).toHaveBeenCalledWith(1);
  });

  it('waits again after each new question, also one with the same number', async () => {
    const run = vi
      .fn()
      .mockRejectedValueOnce(tooMuch(2))
      .mockRejectedValueOnce(tooMuch(2))
      .mockResolvedValue(undefined);
    const user = setup(run);
    await user.click(screen.getByRole('button', { name: 'Delete Trip' }));
    await wait(1000);
    await user.click(confirm());
    expect(run).toHaveBeenCalledTimes(1);

    await user.click(confirm());
    expect(run).toHaveBeenCalledTimes(1);
    await wait(500);
    await user.click(confirm());
    expect(run).toHaveBeenCalledTimes(1);
    await wait(500);
    await user.click(confirm());
    expect(run).toHaveBeenLastCalledWith(2);
    expect(run).toHaveBeenCalledTimes(2);

    await user.click(confirm());
    expect(run).toHaveBeenCalledTimes(2);
    await wait(1000);
    await user.click(confirm());
    expect(run).toHaveBeenLastCalledWith(2);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('waits after a question that comes from a first attempt with none agreed', async () => {
    const run = vi.fn().mockRejectedValueOnce(tooMuch(3)).mockResolvedValue(undefined);
    const user = setup(run, null);
    await user.click(screen.getByRole('button', { name: 'Delete Trip' }));
    await user.click(confirm());
    expect(run).toHaveBeenCalledTimes(1);
    await wait(1000);
    await user.click(confirm());
    expect(run).toHaveBeenLastCalledWith(3);
  });

  it('keeps the accessible name while the button waits', async () => {
    const user = setup(vi.fn(), 2);
    await user.click(screen.getByRole('button', { name: 'Delete Trip' }));
    const name = confirm().getAttribute('aria-label');
    expect(confirm()).toBeDisabled();
    await wait(1000);
    expect(confirm()).toBeEnabled();
    expect(confirm().getAttribute('aria-label')).toBe(name);
  });

  it('starts again after Cancel and asking once more', async () => {
    const user = setup(vi.fn().mockResolvedValue(undefined), 2);
    await user.click(screen.getByRole('button', { name: 'Delete Trip' }));
    await wait(500);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Delete Trip' }));
    await wait(600);
    expect(confirm()).toBeDisabled();
    await wait(400);
    expect(confirm()).toBeEnabled();
  });
});
