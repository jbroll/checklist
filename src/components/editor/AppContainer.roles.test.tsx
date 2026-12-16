import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFolderRow } from '@/test/folderRow';
import { renderWithRowboat, setFolderRoles, setTreeControl } from '@/test/rowboat';
import { AppContainer } from './AppContainer';

const navigateTo = vi.fn();

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});
vi.mock('@/lib/dialog-context', () => ({
  useDialog: () => ({ showConfirm: vi.fn(), showAlert: vi.fn() }),
}));
vi.mock('@/lib/useNavigationHistory', () => ({
  useNavigationHistory: () => ({
    navState: { view: 'main' },
    navigateTo,
    goBack: vi.fn(),
    replaceState: vi.fn(),
  }),
}));

const list = (extra = {}) =>
  makeFolderRow({ id: 'list', name: 'Groceries', expanded: false, ...extra });

describe('opening a list', () => {
  beforeEach(() => {
    navigateTo.mockClear();
    setTreeControl({});
    setFolderRoles({});
  });

  it('creates a session for a writer who has none', async () => {
    setFolderRoles({ list: { role: 'writer', isOwner: false, lost: false } });
    renderWithRowboat(<AppContainer isAuthenticated />, { seed: { folder: [list()] } });
    await userEvent.setup().click(screen.getByText('Groceries'));
    await vi.waitFor(() => expect(navigateTo).toHaveBeenCalled());
    expect(navigateTo.mock.calls[0][0].sessionId).toEqual(expect.any(String));
  });

  it('does not create a session for a reader, and opens the list with none', async () => {
    setFolderRoles({ list: { role: 'reader', isOwner: false, lost: false } });
    const { graph } = renderWithRowboat(<AppContainer isAuthenticated />, {
      seed: { folder: [list()] },
    });
    const before = graph.folder('list').$data.sessions;
    await userEvent.setup().click(screen.getByText('Groceries'));
    await vi.waitFor(() => expect(navigateTo).toHaveBeenCalled());
    expect(navigateTo).toHaveBeenCalledWith({
      view: 'session',
      templateId: 'list',
      sessionId: null,
    });
    expect(graph.folder('list').$data.sessions).toBe(before);
  });
});
