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

  const remove = () =>
    userEvent.click(screen.getByRole('button', { name: /remove garden from this device/i }));
  const confirm = (name: RegExp) => screen.findByRole('button', { name });

  it('asks once before removing, also with no unsent work', async () => {
    n.forget.mockResolvedValue(undefined);
    render(<LostFolderNotice folder={folder} />);
    await remove();
    expect(n.forget).not.toHaveBeenCalled();
    const question = screen.getByRole('status');
    expect(question).toHaveTextContent(
      /this copy is removed from this device and can't be brought back unless it is shared with you again/i,
    );
    expect(question).not.toHaveTextContent(/never saved/);
    await userEvent.click(await confirm(/^remove garden$/i));
    expect(n.forget).not.toHaveBeenCalled();
    await armed();
    await userEvent.click(await confirm(/^remove garden$/i));
    expect(n.forget).toHaveBeenCalledTimes(1);
    expect(n.forget).toHaveBeenCalledWith('folder', 'f1', { discardUnsent: 0 });
  });

  it('asks again, naming the unsent work, each time there is more than was agreed to', async () => {
    n.forget
      .mockRejectedValueOnce(new UnsentWorkError('folder', 'f1', 2))
      .mockRejectedValueOnce(new UnsentWorkError('folder', 'f1', 4))
      .mockResolvedValue(undefined);
    render(<LostFolderNotice folder={folder} />);
    await remove();
    await armed();
    await userEvent.click(await confirm(/^remove garden$/i));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /2 folders or lists with work that was never saved/,
    );
    await armed();
    await userEvent.click(await confirm(/remove garden and delete unsent work/i));
    expect(n.forget).toHaveBeenLastCalledWith('folder', 'f1', { discardUnsent: 2 });
    expect(await screen.findByRole('status')).toHaveTextContent(/4 folders or lists/);
    await armed();
    await userEvent.click(await confirm(/remove garden and delete unsent work/i));
    expect(n.forget).toHaveBeenLastCalledWith('folder', 'f1', { discardUnsent: 4 });
  });

  it('puts Cancel where the first click landed', async () => {
    render(<LostFolderNotice folder={folder} />);
    const idle = screen.getByRole('button', { name: /remove garden from this device/i });
    const at = Array.from((idle.parentElement as HTMLElement).querySelectorAll('button')).indexOf(
      idle,
    );
    await remove();
    const button = await confirm(/^remove garden$/i);
    const buttons = Array.from((button.parentElement as HTMLElement).querySelectorAll('button'));
    expect(buttons[at]?.textContent).toBe('Cancel');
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
    await remove();
    await armed();
    const button = await confirm(/^remove garden$/i);
    await userEvent.click(button);
    await userEvent.click(button);
    expect(n.forget).toHaveBeenCalledTimes(1);
    fail(new Error('locked'));
    expect(await screen.findByRole('alert')).toHaveTextContent('locked');
  });
});
