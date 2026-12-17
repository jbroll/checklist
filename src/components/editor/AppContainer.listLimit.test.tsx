import { screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as subscriptionService from '@/services/subscriptionService';
import { makeFolderRow } from '@/test/folderRow';
import { renderWithRowboat, setFolderRoles, setTreeControl } from '@/test/rowboat';
import { AppContainer } from './AppContainer';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});
vi.mock('@/lib/dialog-context', () => ({
  useDialog: () => ({ showConfirm: vi.fn(), showAlert: vi.fn() }),
}));

const owner = { role: 'admin', isOwner: true, lost: false } as const;
const writer = { role: 'writer', isOwner: false, lost: false } as const;

const ownLists = ['one', 'two', 'three'].map((id) => makeFolderRow({ id, name: `Own ${id}` }));
const folder = (id: string, name: string) => makeFolderRow({ id, name, type: 'folder' });

const freePlan = {
  ...subscriptionService.buildDefaultUserSettings('me', 'me'),
  subscription_status: 'active',
};

const show = () =>
  renderWithRowboat(<AppContainer isAuthenticated />, {
    seed: {
      user_settings: [freePlan],
      folder: [...ownLists, folder('mine', 'My Folder'), folder('theirs', 'Their Folder')],
    },
  });

describe('adding a list with three lists of my own on the free plan', () => {
  beforeEach(() => {
    setTreeControl({ sharedTops: ['theirs'] });
    setFolderRoles({ one: owner, two: owner, three: owner, mine: owner });
  });

  it.each([
    ['shared with me', writer],
    ['whose role is not known yet', undefined],
  ])('is not limited in a folder %s, because the list counts for its owner', async (_what, role) => {
    setFolderRoles({ one: owner, two: owner, three: owner, mine: owner, theirs: role });
    const { graph } = show();
    const user = userEvent.setup();
    await user.click(screen.getByText('Their Folder'));
    await user.click(screen.getByRole('button', { name: 'New list' }));
    await user.type(await screen.findByRole('textbox'), 'Shared Groceries');
    await user.click(screen.getByRole('button', { name: 'Create List' }));
    await waitFor(() =>
      expect(graph.folder.all().map((f) => [f.$data.name, f.$data.parent_id])).toContainEqual([
        'Shared Groceries',
        'theirs',
      ]),
    );
    expect(screen.queryByText(/list limit reached/)).not.toBeInTheDocument();
  });

  it.each([
    ['in my own folder', 'My Folder'],
    ['at the top level', null],
  ])('is limited %s', async (_where, select) => {
    show();
    const user = userEvent.setup();
    if (select) await user.click(screen.getByText(select));
    await user.click(screen.getByRole('button', { name: 'New list' }));
    expect(await screen.findByText(/3 list limit reached/)).toBeInTheDocument();
  });
});
