import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { folderAccess } from '@/lib/folderAccess';
import { makeFolderRow } from '@/test/folderRow';
import { ReadOnlyListView } from './ReadOnlyListView';

const reader = folderAccess({ role: 'reader', isOwner: false, lost: false });

const item = (id: string, name: string, type: 'item' | 'category' = 'item', path = name) => ({
  id,
  name,
  path,
  type,
  sortOrder: 0,
  archived: false,
  expanded: false,
  defaultQuantity: '',
  createdAt: 0,
});

describe('ReadOnlyListView', () => {
  it('shows the items with a note that the list is read-only', () => {
    const template = makeFolderRow({
      id: 'l',
      name: 'Groceries',
      items: [item('1', 'Milk'), item('2', 'Bread')],
    });
    render(<ReadOnlyListView template={template} access={reader} onBack={() => {}} />);
    expect(screen.getByText('Milk')).toBeInTheDocument();
    expect(screen.getByText('Bread')).toBeInTheDocument();
    expect(screen.getByText(/read-only/i)).toBeInTheDocument();
  });

  it('says so when the list has no items', () => {
    render(
      <ReadOnlyListView
        template={makeFolderRow({ id: 'l', name: 'Empty' })}
        access={reader}
        onBack={() => {}}
      />,
    );
    expect(screen.getByText('No items in this list yet.')).toBeInTheDocument();
  });
});
