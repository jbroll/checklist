import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionData } from '@/schema/folder';
import { makeFolderRow } from '@/test/folderRow';
import { renderWithRowboat, setFolderRoles, setTreeControl } from '@/test/rowboat';
import { TreeView } from './TreeView';

vi.mock('@/lib/dialog-context', () => ({
  useDialog: () => ({ showConfirm: vi.fn(), showAlert: vi.fn() }),
}));

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

const row = (id: string, extra = {}) => makeFolderRow({ id, name: id, expanded: true, ...extra });

function show(rows: ReturnType<typeof row>[], control: Parameters<typeof setTreeControl>[0] = {}) {
  setTreeControl(control);
  return renderWithRowboat(<TreeView />, { seed: { folder: rows } });
}

describe('TreeView', () => {
  beforeEach(() => {
    setTreeControl({});
    setFolderRoles({});
  });

  it('shows the own folders in order of sort_key', () => {
    show([row('b', { sort_key: 'm' }), row('a', { sort_key: 'c' })]);
    const names = screen.getAllByText(/^[ab]$/).map((e) => e.textContent);
    expect(names).toEqual(['a', 'b']);
  });

  it('has no Shared with me section when nothing is shared', () => {
    show([row('mine')]);
    expect(screen.queryByText('Shared with me')).not.toBeInTheDocument();
  });

  it('shows a shared folder under Shared with me, also when its parent is not visible', () => {
    show([row('mine'), row('theirs', { parent_id: 'hidden-parent' })], { sharedTops: ['theirs'] });
    const section = screen.getByRole('region', { name: 'Shared with me' });
    expect(section).toHaveTextContent('theirs');
    expect(screen.getByText('mine')).toBeInTheDocument();
    expect(section).not.toHaveTextContent('mine');
  });

  it('shows Shared with me when the person has no folders of their own', () => {
    show([row('theirs')], { sharedTops: ['theirs'] });
    expect(screen.getByRole('region', { name: 'Shared with me' })).toHaveTextContent('theirs');
    expect(screen.queryByText('No lists yet.')).not.toBeInTheDocument();
  });

  it('shows a loading state, not the empty text, until the tree is ready', () => {
    show([], { ready: false });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText('No lists yet.')).not.toBeInTheDocument();
  });

  it('shows the empty text for a ready tree with nothing in it', () => {
    show([]);
    expect(screen.getByText('No lists yet.')).toBeInTheDocument();
  });

  describe('lost folders', () => {
    const removeButtons = () => screen.queryAllByRole('button', { name: /from this device/i });

    it('puts Remove from this device on the top of a lost tree only', () => {
      show([row('top'), row('below', { parent_id: 'top' })], { lost: ['top', 'below'] });
      expect(removeButtons().map((b) => b.getAttribute('aria-label'))).toEqual([
        'Remove top from this device',
      ]);
    });

    it('puts it on a lost folder inside one that is not lost', () => {
      show([row('top'), row('below', { parent_id: 'top' })], { lost: ['below'] });
      expect(removeButtons().map((b) => b.getAttribute('aria-label'))).toEqual([
        'Remove below from this device',
      ]);
    });

    it('shows the notices only once the tree is ready', () => {
      show([], { ready: false });
      expect(screen.queryByTestId('folder-notices')).not.toBeInTheDocument();
    });
  });

  describe('Export on a session', () => {
    const session = (name: string): SessionData => ({
      id: `s-${name}`,
      name,
      itemStates: {},
      archived: false,
      categoryExpanded: {},
      viewMode: 'flat',
      selectedCount: 0,
      checkedCount: 0,
      remainingCount: 0,
      createdAt: 1,
      lastActivityAt: 1,
    });

    async function exportOffered(name: string): Promise<boolean> {
      const user = userEvent.setup();
      let el = screen.getByText(name);
      while (!within(el).queryByRole('button', { name: 'More options' })) {
        el = el.parentElement as HTMLElement;
      }
      await user.click(within(el).getByRole('button', { name: 'More options' }));
      return screen.queryByRole('menuitem', { name: 'Export' }) !== null;
    }

    async function showArchived() {
      const user = userEvent.setup();
      await user.click(screen.getAllByRole('button', { name: 'More options' })[0]);
      await user.click(screen.getByRole('menuitemcheckbox', { name: /Show Archived Lists/ }));
      await user.keyboard('{Escape}');
    }

    beforeEach(() => {
      show([
        row('old', { type: 'folder', archived: true }),
        row('hidden', { parent_id: 'old', sessions: [session('Archived run')] }),
        row('live', { sessions: [session('Live run')] }),
      ]);
    });

    it('is offered for a list that is not archived', async () => {
      expect(await exportOffered('Live run')).toBe(true);
    });

    it('is not offered for a list under an archived folder', async () => {
      await showArchived();
      expect(await exportOffered('Archived run')).toBe(false);
    });
  });

  describe('with a folder selected that the person may not write', () => {
    const reader = { role: 'reader' as const, isOwner: false, lost: false };
    const writer = { role: 'writer' as const, isOwner: false, lost: false };

    function showSelected(selected: string) {
      setTreeControl({ sharedTops: ['theirs'] });
      return renderWithRowboat(<TreeView selectedFolderId={selected} />, {
        seed: { folder: [row('mine', { type: 'folder' }), row('theirs', { type: 'folder' })] },
      });
    }

    it('offers no New folder or New list', () => {
      setFolderRoles({ theirs: reader });
      showSelected('theirs');
      expect(screen.queryByRole('button', { name: 'New folder' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'New list' })).not.toBeInTheDocument();
    });

    it('offers New folder and New list where the person may write', () => {
      setFolderRoles({ theirs: writer });
      showSelected('theirs');
      expect(screen.getByRole('button', { name: 'New folder' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'New list' })).toBeInTheDocument();
    });

    it('disables Import, which would write into the selected folder', async () => {
      setFolderRoles({ theirs: reader });
      showSelected('theirs');
      await userEvent.setup().click(screen.getAllByRole('button', { name: 'More options' })[0]);
      expect(screen.getByRole('menuitem', { name: 'Import' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    });
  });

  describe('sessions of a list the person may not write', () => {
    const session: SessionData = {
      id: 's1',
      name: 'Run',
      itemStates: {},
      archived: false,
      categoryExpanded: {},
      viewMode: 'flat',
      selectedCount: 0,
      checkedCount: 0,
      remainingCount: 0,
      createdAt: 1,
      lastActivityAt: 1,
    };

    async function sessionMenuItems(role: 'reader' | 'writer') {
      setFolderRoles({ live: { role, isOwner: false, lost: false } });
      setTreeControl({});
      renderWithRowboat(<TreeView />, { seed: { folder: [row('live', { sessions: [session] })] } });
      let el = screen.getByText('Run');
      while (!within(el).queryByRole('button', { name: 'More options' })) {
        el = el.parentElement as HTMLElement;
      }
      await userEvent.setup().click(within(el).getByRole('button', { name: 'More options' }));
      return screen.getAllByRole('menuitem').map((item) => item.textContent);
    }

    it('lets a reader only export', async () => {
      expect(await sessionMenuItems('reader')).toEqual(['Export']);
    });

    it('lets a writer rename, export, archive and delete', async () => {
      expect(await sessionMenuItems('writer')).toEqual(['Rename', 'Export', 'Archive', 'Delete']);
    });
  });
});
