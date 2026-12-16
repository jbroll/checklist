/**
 * Tests for FolderNodeView — slice 1 (folders-only). Renders against plain `FolderRow`
 * literals (the rowboat row shape), not a live graph — this component takes `folder` as a
 * prop and never touches `useRowboat`/`useSelect` itself.
 *
 * Drops item-count/duplicate/import/export/share/autocomplete assertions — those menu items
 * were removed from FolderNodeView along with the former `FolderNode` items/sessions surface
 * (see the component's header comment); rename/archive/delete and drag-and-drop reparenting
 * are the only slice-1 concerns left to cover here.
 */

import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FolderRow } from '@/schema/folder';
import { makeFolderRow } from '@/test/folderRow';
import { makeGraph, setActiveGraph, setFolderRoles } from '@/test/rowboat';
import { FolderNodeView } from './FolderNodeView';
import { DragRulesContext, FolderAccessContext } from './treeAccess';

const dnd = vi.hoisted(() => ({
  draggable: vi.fn(),
  droppable: vi.fn(),
  isOver: false,
}));

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

// Mock dnd-kit
vi.mock('@dnd-kit/core', () => ({
  useDraggable: (options: unknown) => {
    dnd.draggable(options);
    return { attributes: {}, listeners: {}, setNodeRef: vi.fn(), isDragging: false };
  },
  useDroppable: (options: unknown) => {
    dnd.droppable(options);
    return { setNodeRef: vi.fn(), isOver: dnd.isOver };
  },
}));

// Mock dialog context
vi.mock('@/lib/dialog-context', () => ({
  useDialog: () => ({
    showConfirm: vi.fn().mockResolvedValue(true),
    showAlert: vi.fn().mockResolvedValue(undefined),
  }),
}));

function makeFolder(overrides: Partial<FolderRow> = {}): FolderRow {
  return makeFolderRow({
    id: `folder-${Math.random().toString(36).slice(2)}`,
    name: 'Test Folder',
    type: 'folder',
    ...overrides,
  });
}

describe('FolderNodeView', () => {
  beforeEach(() => {
    setFolderRoles({});
    setActiveGraph(makeGraph());
  });
  afterEach(() => {
    vi.clearAllMocks();
    dnd.isOver = false;
  });

  const defaultProps = {
    folder: makeFolder(),
    level: 0,
    onToggleExpand: vi.fn(),
  };

  describe('rendering', () => {
    it('renders folder name', () => {
      render(<FolderNodeView {...defaultProps} />);

      expect(screen.getByText('Test Folder')).toBeInTheDocument();
    });

    it('renders folder icon for organizational folders', () => {
      render(<FolderNodeView {...defaultProps} folder={makeFolder({ type: 'folder' })} />);

      const button = screen.getByRole('button', { name: /test folder/i });
      expect(button).toBeInTheDocument();
    });

    it('renders template folder with list icon', () => {
      const templateFolder = makeFolder({ name: 'My List', type: 'template-folder' });
      render(<FolderNodeView {...defaultProps} folder={templateFolder} />);

      expect(screen.getByText('My List')).toBeInTheDocument();
    });

    it('shows archive icon when folder is archived', () => {
      const archivedFolder = makeFolder({ name: 'Archived Folder', archived: true });
      render(<FolderNodeView {...defaultProps} folder={archivedFolder} />);

      expect(screen.getByText('Archived Folder')).toBeInTheDocument();
    });
  });

  describe('selection', () => {
    it('calls onSelect when clicked', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();

      render(<FolderNodeView {...defaultProps} onSelect={onSelect} />);

      await user.click(screen.getByText('Test Folder'));

      expect(onSelect).toHaveBeenCalled();
    });

    it('applies selected styling when isSelected is true', () => {
      render(<FolderNodeView {...defaultProps} isSelected={true} />);

      const button = screen.getByRole('button', { name: /test folder/i });
      expect(button).toHaveClass('bg-green-100');
    });
  });

  describe('expand/collapse', () => {
    it('calls onToggleExpand when expand control is clicked', async () => {
      const user = userEvent.setup();
      setFolderRoles({ [defaultProps.folder.id]: { role: 'writer', isOwner: false, lost: false } });
      const onToggleExpand = vi.fn();

      render(
        <FolderNodeView {...defaultProps} onToggleExpand={onToggleExpand} hasChildren={true} />,
      );

      // Click on the expand/collapse chevron (aria-label is "Expand" when collapsed)
      const expandButton = screen.getByRole('button', { name: /expand/i });
      await user.click(expandButton);

      expect(onToggleExpand).toHaveBeenCalled();
    });
  });

  describe('context menu', () => {
    it('shows rename option in dropdown menu', async () => {
      const user = userEvent.setup();

      render(<FolderNodeView {...defaultProps} />);

      const menuButton = screen.getByRole('button', { name: /more options/i });
      await user.click(menuButton);

      expect(screen.getByText('Rename')).toBeInTheDocument();
    });

    it('shows archive option when not archived and hideArchiveAction is false', async () => {
      const user = userEvent.setup();

      render(<FolderNodeView {...defaultProps} hideArchiveAction={false} />);

      const menuButton = screen.getByRole('button', { name: /more options/i });
      await user.click(menuButton);

      expect(screen.getByText('Archive')).toBeInTheDocument();
    });

    it('shows restore option when archived', async () => {
      const user = userEvent.setup();
      const archivedFolder = makeFolder({ name: 'Archived', archived: true });

      render(
        <FolderNodeView {...defaultProps} folder={archivedFolder} hideArchiveAction={false} />,
      );

      const menuButton = screen.getByRole('button', { name: /more options/i });
      await user.click(menuButton);

      expect(screen.getByText('Restore')).toBeInTheDocument();
    });

    it('hides archive/restore option when hideArchiveAction is true', async () => {
      const user = userEvent.setup();

      render(<FolderNodeView {...defaultProps} hideArchiveAction={true} />);

      const menuButton = screen.getByRole('button', { name: /more options/i });
      await user.click(menuButton);

      expect(screen.queryByText('Archive')).not.toBeInTheDocument();
    });

    it('shows delete option', async () => {
      const user = userEvent.setup();

      render(<FolderNodeView {...defaultProps} />);

      const menuButton = screen.getByRole('button', { name: /more options/i });
      await user.click(menuButton);

      expect(screen.getByText('Delete')).toBeInTheDocument();
    });
  });

  describe('editing', () => {
    it('enters edit mode when rename is clicked', async () => {
      const user = userEvent.setup();

      render(<FolderNodeView {...defaultProps} />);

      const menuButton = screen.getByRole('button', { name: /more options/i });
      await user.click(menuButton);
      await user.click(screen.getByText('Rename'));

      expect(screen.getByRole('textbox')).toBeInTheDocument();
      expect(screen.getByRole('textbox')).toHaveValue('Test Folder');
    });

    it('calls onRename when name is changed and saved', async () => {
      const user = userEvent.setup();
      const onRename = vi.fn();

      render(<FolderNodeView {...defaultProps} onRename={onRename} />);

      await user.click(screen.getByRole('button', { name: /more options/i }));
      await user.click(screen.getByText('Rename'));

      const input = screen.getByRole('textbox');
      await user.clear(input);
      await user.type(input, 'New Name{Enter}');

      expect(onRename).toHaveBeenCalledWith('New Name');
    });

    it('cancels edit on Escape', async () => {
      const user = userEvent.setup();
      const onRename = vi.fn();

      render(<FolderNodeView {...defaultProps} onRename={onRename} />);

      await user.click(screen.getByRole('button', { name: /more options/i }));
      await user.click(screen.getByText('Rename'));

      const input = screen.getByRole('textbox');
      await user.type(input, 'New Name{Escape}');

      expect(onRename).not.toHaveBeenCalled();
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    });

    it('auto-starts editing when autoStartEditing is true', () => {
      const onAutoEditStarted = vi.fn();

      render(
        <FolderNodeView
          {...defaultProps}
          autoStartEditing={true}
          onAutoEditStarted={onAutoEditStarted}
        />,
      );

      expect(screen.getByRole('textbox')).toBeInTheDocument();
      expect(onAutoEditStarted).toHaveBeenCalled();
    });
  });

  describe('children', () => {
    it('renders children when provided', () => {
      render(
        <FolderNodeView {...defaultProps} folder={makeFolder({ expanded: true })}>
          <div data-testid="child-content">Child Content</div>
        </FolderNodeView>,
      );

      expect(screen.getByTestId('child-content')).toBeInTheDocument();
    });
  });

  describe('roles', () => {
    const roleOf = (role: 'reader' | 'writer' | 'admin' | null, isOwner = false, lost = false) => ({
      role,
      isOwner,
      lost,
    });

    async function menuItems(folder = defaultProps.folder) {
      const user = userEvent.setup();
      render(<FolderNodeView {...defaultProps} folder={folder} />);
      await user.click(screen.getByRole('button', { name: /more options/i }));
      return screen.queryAllByRole('menuitem').map((item) => item.textContent);
    }

    it('gives a reader no action, no drag and no drop', async () => {
      const folder = makeFolder({ type: 'folder' });
      setFolderRoles({ [folder.id]: roleOf('reader') });
      render(<FolderNodeView {...defaultProps} folder={folder} />);
      expect(dnd.draggable).toHaveBeenLastCalledWith(expect.objectContaining({ disabled: true }));
      expect(dnd.droppable).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ refused: true }) }),
      );
    });

    it('has no menu for a reader', () => {
      setFolderRoles({ [defaultProps.folder.id]: roleOf('reader') });
      render(<FolderNodeView {...defaultProps} />);
      expect(screen.queryByRole('button', { name: /more options/i })).not.toBeInTheDocument();
    });

    it('gives a writer every action but Share', async () => {
      setFolderRoles({ [defaultProps.folder.id]: roleOf('writer') });
      expect(await menuItems()).toEqual(['Rename', 'Archive', 'Delete']);
    });

    it('gives an admin Share too', async () => {
      setFolderRoles({ [defaultProps.folder.id]: roleOf('admin') });
      expect(await menuItems()).toEqual(['Rename', 'Share', 'Archive', 'Delete']);
    });

    it('keeps every action while the role is unknown', async () => {
      expect(await menuItems()).toEqual(['Rename', 'Share', 'Archive', 'Delete']);
    });

    it('offers no Share on an unsent item that cannot be saved where it is', async () => {
      setFolderRoles({ [defaultProps.folder.id]: roleOf(null) });
      expect(await menuItems()).toEqual(['Rename', 'Archive', 'Delete']);
    });

    it('treats a lost folder as a reader', () => {
      setFolderRoles({ [defaultProps.folder.id]: roleOf('writer', false, true) });
      render(<FolderNodeView {...defaultProps} />);
      expect(screen.queryByRole('button', { name: /more options/i })).not.toBeInTheDocument();
    });

    it('lets a writer drag a folder out of a parent it writes', () => {
      setFolderRoles({ [defaultProps.folder.id]: roleOf('writer') });
      render(
        <FolderAccessContext.Provider
          value={{ write: true, share: false, owner: false, known: true }}
        >
          <FolderNodeView {...defaultProps} />
        </FolderAccessContext.Provider>,
      );
      expect(dnd.draggable).toHaveBeenLastCalledWith(expect.objectContaining({ disabled: false }));
    });

    it('does not let a lost folder be dragged out of a writable parent', () => {
      setFolderRoles({ [defaultProps.folder.id]: roleOf('writer', false, true) });
      render(
        <FolderAccessContext.Provider
          value={{ write: true, share: false, owner: false, known: true }}
        >
          <FolderNodeView {...defaultProps} />
        </FolderAccessContext.Provider>,
      );
      expect(dnd.draggable).toHaveBeenLastCalledWith(expect.objectContaining({ disabled: true }));
    });

    it('lets only the owner drag a top-level folder', () => {
      setFolderRoles({ [defaultProps.folder.id]: roleOf('writer') });
      const { unmount } = render(<FolderNodeView {...defaultProps} />);
      expect(dnd.draggable).toHaveBeenLastCalledWith(expect.objectContaining({ disabled: true }));
      unmount();
      setFolderRoles({ [defaultProps.folder.id]: roleOf('admin', true) });
      render(<FolderNodeView {...defaultProps} />);
      expect(dnd.draggable).toHaveBeenLastCalledWith(expect.objectContaining({ disabled: false }));
    });

    it('offers no drop where the rules say the drag would be refused', () => {
      render(
        <DragRulesContext.Provider value={{ canDropOn: () => false }}>
          <FolderNodeView {...defaultProps} folder={makeFolder({ type: 'folder' })} />
        </DragRulesContext.Provider>,
      );
      expect(dnd.droppable).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ refused: true }) }),
      );
    });

    it('keeps a list a drop target that is not a folder, and never highlights it', () => {
      dnd.isOver = true;
      const highlighted = (type: 'folder' | 'template-folder') => {
        const { container, unmount } = render(
          <FolderNodeView {...defaultProps} folder={makeFolder({ type })} />,
        );
        const found = container.querySelector('.border-dashed') !== null;
        unmount();
        return found;
      };
      expect(highlighted('folder')).toBe(true);
      expect(highlighted('template-folder')).toBe(false);
      const options = dnd.droppable.mock.lastCall?.[0];
      expect(options.disabled ?? false).toBe(false);
      expect(options.data.isFolder).toBe(false);
    });

    it('opens a folder on this device only while the role is unknown, and keeps it open', async () => {
      const user = userEvent.setup();
      const onToggleExpand = vi.fn();
      const tree = () => (
        <FolderNodeView {...defaultProps} onToggleExpand={onToggleExpand} hasChildren>
          <p>inside</p>
        </FolderNodeView>
      );
      const { rerender } = render(tree());
      await user.click(screen.getByRole('button', { name: /expand/i }));
      expect(screen.getByText('inside')).toBeInTheDocument();
      expect(onToggleExpand).not.toHaveBeenCalled();

      setFolderRoles({ [defaultProps.folder.id]: roleOf('writer') });
      rerender(tree());
      expect(screen.getByText('inside')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /collapse/i }));
      expect(screen.queryByText('inside')).not.toBeInTheDocument();
      expect(onToggleExpand).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: /expand/i }));
      expect(onToggleExpand).toHaveBeenCalledTimes(1);
    });

    it('opens a reader folder without writing the shared row', async () => {
      const user = userEvent.setup();
      const onToggleExpand = vi.fn();
      setFolderRoles({ [defaultProps.folder.id]: roleOf('reader') });
      render(
        <FolderNodeView {...defaultProps} onToggleExpand={onToggleExpand} hasChildren>
          <p>inside</p>
        </FolderNodeView>,
      );
      expect(screen.queryByText('inside')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /expand/i }));
      expect(screen.getByText('inside')).toBeInTheDocument();
      expect(onToggleExpand).not.toHaveBeenCalled();
    });

    it('passes the role to the selection handler', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      setFolderRoles({ [defaultProps.folder.id]: roleOf('reader') });
      render(<FolderNodeView {...defaultProps} onSelect={onSelect} />);
      await user.click(screen.getByText('Test Folder'));
      expect(onSelect).toHaveBeenCalledWith({
        write: false,
        share: false,
        owner: false,
        known: true,
      });
    });
  });

  describe('permanent delete', () => {
    const roleOf = (role: 'reader' | 'writer' | 'admin', isOwner = false) => ({
      role,
      isOwner,
      lost: false,
    });
    const parent = (write: boolean) => ({ write, share: false, owner: false, known: true });

    async function open(
      role: ReturnType<typeof roleOf> | undefined,
      parentAccess: ReturnType<typeof parent> | null,
      onDelete = vi.fn(),
    ) {
      const folder = makeFolder({ archived: true });
      setFolderRoles({ [folder.id]: role });
      const tree = <FolderNodeView {...defaultProps} folder={folder} onDelete={onDelete} />;
      const user = userEvent.setup();
      render(
        parentAccess ? (
          <FolderAccessContext.Provider value={parentAccess}>{tree}</FolderAccessContext.Provider>
        ) : (
          tree
        ),
      );
      await user.click(screen.getByRole('button', { name: /more options/i }));
      return { user, onDelete, items: screen.queryAllByRole('menuitem').map((i) => i.textContent) };
    }

    it.each([
      ['a writer on a shared top-level folder', roleOf('writer'), null, false],
      ['an admin on a shared top-level folder', roleOf('admin'), null, false],
      ['a writer on a folder inside it', roleOf('writer'), parent(true), true],
      [
        'an item shared directly under a parent that is read-only',
        roleOf('writer'),
        parent(false),
        false,
      ],
      ['an unknown role', undefined, null, false],
      ['the owner', roleOf('admin', true), null, true],
    ])('%s', async (_name, role, parentAccess, offered) => {
      const { items } = await open(role, parentAccess);
      expect(items.includes('Delete')).toBe(offered);
      expect(items).toContain('Restore');
    });
  });
});
