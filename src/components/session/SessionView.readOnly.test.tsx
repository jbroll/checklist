import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NavState } from '@/lib/useNavigationHistory';
import { makeFolderRow } from '@/test/folderRow';
import { SessionView } from './SessionView';

const { mockGraph, folderRole } = vi.hoisted(() => ({
  mockGraph: {
    user_settings: { all: () => [{ $data: { view_template_category_expanded: {} } }] },
  },
  folderRole: { current: undefined as unknown },
}));

vi.mock('@/rowboat', () => ({
  useRowboat: () => mockGraph,
  useSelect: (fn: () => unknown) => fn(),
  useFolderRole: () => folderRole.current,
}));

const mockNavigateTo = vi.fn();
let mockNavState: NavState = {
  view: 'session',
  templateId: 'template-1',
  sessionId: 'session-1',
  editing: false,
};

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DragOverlay: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  closestCenter: vi.fn(),
  useSensors: () => [],
  useSensor: vi.fn(() => ({})),
  MouseSensor: vi.fn(),
  TouchSensor: vi.fn(),
  useDraggable: () => ({ attributes: {}, listeners: {}, setNodeRef: vi.fn(), isDragging: false }),
  useDroppable: () => ({ setNodeRef: vi.fn(), isOver: false }),
}));

vi.mock('@/services/sessionService', () => ({
  updateViewMode: vi.fn(),
  createSession: vi.fn(),
  toggleItemSelected: vi.fn(),
  toggleItemChecked: vi.fn(),
  batchSelectItems: vi.fn(),
  invertItemSelection: vi.fn(),
  updateSessionItemNotes: vi.fn(),
}));
vi.mock('@/services/templateService', () => ({}));
vi.mock('@/services/viewStateService', () => ({ toggleTemplateCategoryExpanded: vi.fn() }));
vi.mock('@/services/userSettingsService', () => ({
  getTemplateAutocompleteDomain: vi.fn(() => 'grocery'),
  getTemplateAutoCategorizeEnabled: vi.fn(() => false),
}));
vi.mock('@/lib/dialog-context', () => ({
  useDialog: () => ({ showAlert: vi.fn(), showConfirm: vi.fn(() => Promise.resolve(true)) }),
}));

function createMockItem(id: string, name: string) {
  return {
    id,
    name,
    path: name.toLowerCase(),
    type: 'item' as const,
    sortOrder: 0,
    archived: false,
    expanded: false,
    defaultQuantity: '',
    createdAt: Date.now(),
  };
}

function createMockSession(
  id: string,
  itemStates: Record<string, { selected: boolean; checked: boolean }> = {},
) {
  return {
    id,
    itemStates,
    archived: false,
    categoryExpanded: {},
    viewMode: 'zone-in-hierarchy' as const,
    selectedCount: 0,
    checkedCount: 0,
    remainingCount: 0,
    createdAt: Date.now(),
    lastActivityAt: Date.now(),
  };
}

function createMockTemplate(
  id: string,
  items: ReturnType<typeof createMockItem>[],
  sessions: unknown[],
) {
  return makeFolderRow({
    id,
    name: 'Test Template',
    items,
    sessions: sessions as never,
    show_zone_headings: true,
  });
}

function createDefaultProps(overrides = {}) {
  const items = [createMockItem('item-1', 'Milk'), createMockItem('item-2', 'Bread')];
  const template = makeFolderRow({
    id: 'template-1',
    name: 'Test Template',
    items,
    sessions: [createMockSession('session-1')],
    show_zone_headings: true,
  });
  return {
    template,
    sessionId: 'session-1',
    onBack: vi.fn(),
    onSwitchSession: vi.fn(),
    navState: mockNavState,
    navigateTo: mockNavigateTo,
    goBack: vi.fn(),
    ...overrides,
  };
}

describe('SessionView by role', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    folderRole.current = undefined;
    mockNavState = {
      view: 'session',
      templateId: 'template-1',
      sessionId: 'session-1',
      editing: false,
    };
  });

  describe('a list the person may only read', () => {
    beforeEach(() => {
      folderRole.current = { role: 'reader', isOwner: false, lost: false };
    });

    function readerProps(overrides = {}) {
      const items = [
        createMockItem('item-1', 'Milk', 'item'),
        createMockItem('item-2', 'Bread', 'item'),
      ];
      const session = createMockSession('session-1', {
        'item-1': { selected: true, checked: false },
      });
      const template = createMockTemplate('template-1', items, [session]);
      return createDefaultProps({ template, ...overrides });
    }

    it('says it is read-only and offers no New, add or view change', () => {
      render(<SessionView {...readerProps()} />);
      expect(screen.getByText(/read-only/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'New' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add and edit items' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Switch to .* view$/ })).not.toBeInTheDocument();
    });

    it('shows what is checked and offers no way to check or deselect', async () => {
      render(<SessionView {...readerProps()} />);
      expect(screen.getByText('Milk')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Mark Milk as checked/ }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Deselect item' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /note/i })).not.toBeInTheDocument();
    });

    it('keeps the edit form closed when the history says editing', () => {
      mockNavState = { ...(mockNavState as object), editing: true } as NavState;
      render(<SessionView {...readerProps({ navState: mockNavState })} />);
      expect(screen.queryByPlaceholderText('Item name...')).not.toBeInTheDocument();
      expect(screen.getByText('Milk')).toBeInTheDocument();
    });

    it('does not open the edit form on n', async () => {
      const user = userEvent.setup();
      render(<SessionView {...readerProps()} />);
      await user.keyboard('n');
      expect(mockNavigateTo).not.toHaveBeenCalled();
    });

    it('does not invite a reader to edit when nothing is selected', () => {
      render(<SessionView {...createDefaultProps()} />);
      expect(screen.getByText('No items selected for this session.')).toBeInTheDocument();
      expect(screen.queryByText('Edit to select default items')).not.toBeInTheDocument();
    });

    it('treats a lost folder as read-only', () => {
      folderRole.current = { role: 'writer', isOwner: false, lost: true };
      render(<SessionView {...readerProps()} />);
      expect(screen.queryByRole('button', { name: 'New' })).not.toBeInTheDocument();
    });
  });

  describe('a list the person may write', () => {
    it('keeps New and add while the role is unknown', () => {
      render(<SessionView {...createDefaultProps()} />);
      expect(screen.getByRole('button', { name: 'New' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add and edit items' })).toBeInTheDocument();
    });
  });
});
