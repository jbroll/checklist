import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFolderRow } from '@/test/folderRow';
import { renderWithRowboat, setTreeControl } from '@/test/rowboat';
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
  beforeEach(() => setTreeControl({}));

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
});
