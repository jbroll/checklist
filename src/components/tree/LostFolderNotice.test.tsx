import { UnsentWorkError } from '@jbroll/rowboat-client';
import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFolderRow } from '@/test/folderRow';
import { type NoticeControl, resetNotices } from '@/test/rowboat';
import { LostFolderNotice } from './LostFolderNotice';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

const folder = makeFolderRow({ id: 'f1', name: 'Garden', updated_at: Date.UTC(2026, 10, 3, 12) });
const armed = () => act(() => vi.advanceTimersByTimeAsync(1000));

let n: NoticeControl;

describe('LostFolderNotice', () => {
  afterEach(() => vi.useRealTimers());

  beforeEach(() => {
    n = resetNotices();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it('says it is no longer shared and when it last changed', () => {
    render(<LostFolderNotice folder={folder} />);
    expect(screen.getByText('No longer shared with you')).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(new Date(folder.updated_at).toLocaleDateString())),
    ).toBeVisible();
  });

  it('removes the folder from this device with no unsent work', async () => {
    n.forget.mockResolvedValue(undefined);
    render(<LostFolderNotice folder={folder} />);
    await userEvent.click(screen.getByRole('button', { name: /remove garden from this device/i }));
    expect(n.forget).toHaveBeenCalledWith('folder', 'f1', { discardUnsent: 0 });
  });

  it('asks first, naming how many items with unsent work go, and passes that number', async () => {
    n.forget
      .mockRejectedValueOnce(new UnsentWorkError('folder', 'f1', 2))
      .mockResolvedValue(undefined);
    render(<LostFolderNotice folder={folder} />);
    await userEvent.click(screen.getByRole('button', { name: /remove garden from this device/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /2 folders or lists with work that was never saved/,
    );
    expect(n.forget).toHaveBeenCalledTimes(1);
    await armed();
    await userEvent.click(
      screen.getByRole('button', { name: /remove garden and delete unsent work/i }),
    );
    expect(n.forget).toHaveBeenLastCalledWith('folder', 'f1', { discardUnsent: 2 });
  });

  it('shows the visible confirm text and puts Cancel where the first click landed', async () => {
    n.forget.mockRejectedValueOnce(new UnsentWorkError('folder', 'f1', 2));
    render(<LostFolderNotice folder={folder} />);
    const idle = screen.getByRole('button', { name: /remove garden from this device/i });
    const at = Array.from((idle.parentElement as HTMLElement).querySelectorAll('button')).indexOf(
      idle,
    );
    await userEvent.click(idle);
    const confirm = await screen.findByRole('button', {
      name: /remove garden and delete unsent work/i,
    });
    expect(confirm).toHaveTextContent('Remove Garden and delete unsent work');
    const buttons = Array.from((confirm.parentElement as HTMLElement).querySelectorAll('button'));
    expect(buttons[at]?.textContent).toBe('Cancel');
  });

  it('asks again with the larger number if more work arrived meanwhile', async () => {
    n.forget
      .mockRejectedValueOnce(new UnsentWorkError('folder', 'f1', 1))
      .mockRejectedValueOnce(new UnsentWorkError('folder', 'f1', 4))
      .mockResolvedValue(undefined);
    render(<LostFolderNotice folder={folder} />);
    await userEvent.click(screen.getByRole('button', { name: /remove garden from this device/i }));
    await armed();
    await userEvent.click(
      await screen.findByRole('button', { name: /remove garden and delete unsent work/i }),
    );
    await armed();
    await userEvent.click(
      await screen.findByRole('button', { name: /remove garden and delete unsent work/i }),
    );
    expect(n.forget).toHaveBeenLastCalledWith('folder', 'f1', { discardUnsent: 4 });
  });

  it('shows a failure and runs once at a time', async () => {
    let fail: (e: Error) => void = () => {};
    n.forget.mockImplementation(
      () =>
        new Promise<void>((_, reject) => {
          fail = reject;
        }),
    );
    render(<LostFolderNotice folder={folder} />);
    const button = screen.getByRole('button', { name: /remove garden from this device/i });
    await userEvent.click(button);
    await userEvent.click(button);
    expect(n.forget).toHaveBeenCalledTimes(1);
    fail(new Error('locked'));
    expect(await screen.findByRole('alert')).toHaveTextContent('locked');
  });
});
