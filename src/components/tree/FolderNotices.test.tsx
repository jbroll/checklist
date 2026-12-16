import { UnsentWorkError } from '@jbroll/rowboat-client';
import { act, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFolderRow } from '@/test/folderRow';
import {
  type NoticeControl,
  renderWithRowboat,
  resetNotices,
  setFolderRoles,
  setTreeControl,
} from '@/test/rowboat';
import { FolderNotices } from './FolderNotices';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

const row = (id: string, extra = {}) => makeFolderRow({ id, name: id, ...extra });
const writer = { role: 'writer' as const, isOwner: false, lost: false };

const refused = (id: string, reason = 'parent_changed') => ({
  table: 'folder',
  id,
  reason: reason as 'parent_changed',
  at: 1,
});
const dropped = (id: string, columns = ['name'], reason = 'not_writer') => ({
  table: 'folder',
  id,
  reason: reason as 'not_writer',
  columns,
  at: 1,
});
const aside = (id: string, extra = {}) => ({
  table: 'folder',
  id,
  reason: 'parent_gone' as const,
  at: 1,
  ops: [],
  content: 0,
  ...extra,
});
const unplacedItem = (id: string, extra = {}) =>
  aside(id, { pendingCreate: { createId: 1, stamp: 's' }, placeable: true, ...extra });

const listItem = (id: string) => ({
  id,
  name: id,
  type: 'item' as const,
  path: id,
  expanded: false,
  sortOrder: 0,
  archived: false,
  defaultQuantity: '',
  createdAt: 1,
});
const listSession = (id: string) => ({
  id,
  name: id,
  itemStates: {},
  archived: false,
  categoryExpanded: {},
  viewMode: 'flat' as const,
  selectedCount: 0,
  checkedCount: 0,
  remainingCount: 0,
  createdAt: 1,
  lastActivityAt: 1,
});
const fullList = (id: string, extra = {}) =>
  row(id, {
    parent_id: 'gone',
    items: [listItem('a'), listItem('b'), listItem('c')],
    sessions: [listSession('s1')],
    ...extra,
  });

const armed = () => act(() => vi.advanceTimersByTimeAsync(1000));

let n: NoticeControl;

function show(rows = [row('Groceries'), row('Trip')]) {
  setFolderRoles({ Groceries: writer, Trip: writer });
  return renderWithRowboat(<FolderNotices />, { seed: { folder: rows } });
}

describe('FolderNotices', () => {
  afterEach(() => vi.useRealTimers());

  beforeEach(() => {
    setTreeControl({});
    setFolderRoles({});
    n = resetNotices();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it('shows nothing, not even a heading, when there is nothing to report', () => {
    show();
    expect(screen.getByTestId('folder-notices')).toBeEmptyDOMElement();
  });

  describe('refused and dropped changes', () => {
    it('says what was refused, naming the folder and the reason', () => {
      n.refused.changes = [refused('Groceries')];
      show();
      expect(screen.getByTestId('folder-notices')).toHaveTextContent(
        /Groceries.*Someone else moved it first/,
      );
    });

    it.each([
      ['parent_changed', 'Someone else moved it first'],
      ['not_writer', "You can't change that folder"],
      ['not_empty', 'It still has something in it'],
      ['parent_gone', 'That folder was deleted'],
      ['tree_cycle', 'It would end up inside itself'],
      ['other_owner', 'It belongs to someone else'],
      ['id_taken', "This folder can't be saved"],
      ['group_exists', "This folder can't be saved"],
      ['group_invalid', "This folder can't be saved"],
    ])('words %s as "%s"', (code, text) => {
      n.refused.changes = [refused('Groceries', code)];
      show();
      expect(screen.getByTestId('folder-notices')).toHaveTextContent(text);
    });

    it('shows an unknown code as it is', () => {
      n.dropped.changes = [dropped('Groceries', ['name'], 'blob_missing')];
      show();
      expect(screen.getByTestId('folder-notices')).toHaveTextContent('blob_missing');
    });

    it('says a missing folder is not available, without an id', () => {
      n.refused.changes = [refused('gone-id')];
      show();
      const text = screen.getByTestId('folder-notices').textContent;
      expect(text).toContain("a folder that isn't available any more");
      expect(text).not.toContain('gone-id');
    });

    it.each([
      'unauthorized_group',
      'unknown_group',
      'not_writer',
      'id_taken',
    ])('says that the changes dropped for %s will not be saved', (reason) => {
      n.dropped.changes = [dropped('Trip', ['items'], reason)];
      show();
      const notices = screen.getByTestId('folder-notices');
      expect(notices).toHaveTextContent(
        /Your change to Trip was given up on: .*\. Your changes to it that weren't saved yet won't be saved and may already be gone from this device\./,
      );
      expect(notices).not.toHaveTextContent(/saved anyway/);
    });

    it.each([
      [['__deleted']],
      [['__deleted', '__row']],
    ])('says nothing about other changes when only a delete was dropped (%j)', (columns) => {
      n.dropped.changes = [dropped('Trip', columns, 'unauthorized_group')];
      show();
      const notices = screen.getByTestId('folder-notices');
      expect(notices).toHaveTextContent(/Deleting Trip was given up on/);
      expect(notices).not.toHaveTextContent(/weren't saved yet/);
    });

    it('tells a dropped new item and a dropped delete apart from an edit', () => {
      n.dropped.changes = [dropped('Trip', ['__created']), dropped('Groceries', ['__deleted'])];
      show();
      const items = within(screen.getByTestId('folder-notices')).getAllByRole('listitem');
      expect(items[0]).toHaveTextContent(/new/i);
      expect(items[1]).toHaveTextContent(/delet/i);
    });

    it('Dismiss clears both lists and reports no failure', async () => {
      n.refused.changes = [refused('Groceries')];
      n.dropped.changes = [dropped('Trip')];
      show();
      await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
      expect(n.refused.clear).toHaveBeenCalledTimes(1);
      expect(n.dropped.clear).toHaveBeenCalledTimes(1);
    });

    it('shows a failed Dismiss and runs once while it is running', async () => {
      let fail: (e: Error) => void = () => {};
      n.refused.clear = vi.fn(
        () =>
          new Promise<void>((_, reject) => {
            fail = reject;
          }),
      );
      n.refused.changes = [refused('Groceries')];
      show();
      const dismiss = screen.getByRole('button', { name: /dismiss/i });
      await userEvent.click(dismiss);
      await userEvent.click(dismiss);
      expect(n.refused.clear).toHaveBeenCalledTimes(1);
      expect(dismiss).toBeDisabled();
      await act(async () => fail(new Error('disk full')));
      expect(screen.getByRole('alert')).toHaveTextContent('disk full');
      expect(dismiss).toBeEnabled();
    });

    it('moves focus to the notices after a dismiss', async () => {
      n.refused.changes = [refused('Groceries')];
      show();
      await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
      expect(screen.getByTestId('folder-notices')).toHaveFocus();
    });
  });

  describe("Couldn't be placed", () => {
    it('lists each set-aside folder by name', () => {
      n.unplaced.items = [unplacedItem('Trip'), unplacedItem('Groceries')];
      show();
      const section = screen.getByRole('region', { name: "Couldn't be placed" });
      expect(within(section).getAllByRole('listitem')).toHaveLength(2);
      expect(section).toHaveTextContent('Trip');
    });

    it('offers Choose a folder only when the item is placeable', () => {
      n.unplaced.items = [unplacedItem('Trip', { placeable: false })];
      show();
      expect(screen.queryByRole('button', { name: /choose a folder/i })).not.toBeInTheDocument();
    });

    it('offers only folders the person writes that are neither lost nor archived, and the top level', async () => {
      n.unplaced.items = [unplacedItem('Trip')];
      setTreeControl({ lost: ['Lost'], unsent: ['Trip'] });
      setFolderRoles({
        Trip: writer,
        Mine: writer,
        Reader: { ...writer, role: 'reader' },
        Lost: writer,
        Old: writer,
        AList: writer,
      });
      renderWithRowboat(<FolderNotices />, {
        seed: {
          folder: [
            row('Trip', { type: 'folder', parent_id: 'gone' }),
            row('Mine', { type: 'folder' }),
            row('Reader', { type: 'folder' }),
            row('Lost', { type: 'folder' }),
            row('Old', { type: 'folder', archived: true }),
            row('AList', { type: 'template-folder' }),
          ],
        },
      });
      await userEvent.click(screen.getByRole('button', { name: /choose a folder for trip/i }));
      const options = within(screen.getByRole('combobox')).getAllByRole('option');
      expect(options.map((o) => o.textContent)).toEqual(['Top level', 'Mine']);
    });

    it('leaves out every set-aside folder and what is below it, and a role of null', async () => {
      n.unplaced.items = [unplacedItem('Trip'), unplacedItem('Camp')];
      n.quarantined.items = [aside('Newbie', { pendingCreate: { createId: 2, stamp: 's' } })];
      setTreeControl({});
      setFolderRoles({
        Trip: writer,
        Camp: writer,
        Newbie: writer,
        Under: writer,
        Mine: writer,
        Unsent: { role: null, isOwner: false, lost: false },
      });
      renderWithRowboat(<FolderNotices />, {
        seed: {
          folder: [
            row('Mine', { type: 'folder', sort_key: 'a' }),
            row('Trip', { type: 'folder', parent_id: 'Mine', sort_key: 'b' }),
            row('Camp', { type: 'folder', parent_id: 'Mine', sort_key: 'c' }),
            row('Under', { type: 'folder', parent_id: 'Camp' }),
            row('Newbie', { type: 'folder', parent_id: 'Mine', sort_key: 'd' }),
            row('Unsent', { type: 'folder', sort_key: 'e' }),
          ],
        },
      });
      await userEvent.click(screen.getByRole('button', { name: /choose a folder for trip/i }));
      const options = within(screen.getByRole('combobox')).getAllByRole('option');
      expect(options.map((o) => o.textContent)).toEqual(['Top level', 'Mine']);
    });

    it('places the item in the chosen folder', async () => {
      n.unplaced.items = [unplacedItem('Trip')];
      n.unplaced.place = vi.fn().mockResolvedValue(undefined);
      show([row('Trip', { parent_id: 'gone' }), row('Mine', { type: 'folder' })]);
      setFolderRoles({ Trip: writer, Mine: writer });
      await userEvent.click(screen.getByRole('button', { name: /choose a folder for trip/i }));
      await userEvent.selectOptions(screen.getByRole('combobox'), 'Mine');
      await userEvent.click(screen.getByRole('button', { name: /move trip here/i }));
      expect(n.unplaced.place).toHaveBeenCalledWith('Trip', 'Mine');
    });

    it('places at the top level with null', async () => {
      n.unplaced.items = [unplacedItem('Trip')];
      n.unplaced.place = vi.fn().mockResolvedValue(undefined);
      show();
      await userEvent.click(screen.getByRole('button', { name: /choose a folder for trip/i }));
      await userEvent.click(screen.getByRole('button', { name: /move trip here/i }));
      expect(n.unplaced.place).toHaveBeenCalledWith('Trip', null);
    });

    it('shows a failed place and keeps the item', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      n.unplaced.items = [unplacedItem('Trip')];
      n.unplaced.place = vi
        .fn()
        .mockRejectedValue(new Error('placeRefused: folder/f-123 is set aside too'));
      show();
      await userEvent.click(screen.getByRole('button', { name: /choose a folder for trip/i }));
      await userEvent.click(screen.getByRole('button', { name: /move trip here/i }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/Trip couldn't be moved there/);
      expect(alert.textContent).not.toContain('f-123');
      expect(screen.getByRole('region', { name: "Couldn't be placed" })).toHaveTextContent('Trip');
    });

    it('asks before discarding and says its unsent items go too', async () => {
      n.unplaced.items = [unplacedItem('Trip', { content: 2 })];
      n.unplaced.discard = vi.fn().mockResolvedValue(undefined);
      show();
      await userEvent.click(screen.getByRole('button', { name: /^delete trip$/i }));
      expect(n.unplaced.discard).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent(
        /2 items with work that was never saved/,
      );
      const confirm = screen.getByRole('button', { name: /delete trip and 2 unsent items/i });
      expect(confirm).toHaveTextContent('Delete Trip and 2 unsent items');
      await armed();
      await userEvent.click(confirm);
      expect(n.unplaced.discard).toHaveBeenCalledWith('Trip', 2);
    });

    it('says a single unsent item is in the folder and goes with it', async () => {
      n.unplaced.items = [unplacedItem('Trip', { content: 1 })];
      show();
      expect(screen.getByRole('region', { name: "Couldn't be placed" })).toHaveTextContent(
        /1 item with work that was never saved is in it\./,
      );
      await userEvent.click(screen.getByRole('button', { name: /^delete trip$/i }));
      expect(screen.getByRole('status')).toHaveTextContent(
        /1 item with work that was never saved goes with it\./,
      );
    });

    it('can be cancelled without deleting', async () => {
      n.unplaced.items = [unplacedItem('Trip')];
      show();
      await userEvent.click(screen.getByRole('button', { name: /^delete trip$/i }));
      await userEvent.click(screen.getByRole('button', { name: /cancel/i }));
      expect(n.unplaced.discard).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /^delete trip$/i })).toBeInTheDocument();
    });

    it('asks again with the new count, through another button, when more work arrived', async () => {
      n.unplaced.items = [unplacedItem('Trip', { content: 1 })];
      n.unplaced.discard = vi
        .fn()
        .mockRejectedValueOnce(new UnsentWorkError('folder', 'Trip', 3))
        .mockResolvedValue(undefined);
      show();
      await userEvent.click(screen.getByRole('button', { name: /^delete trip$/i }));
      const first = screen.getByRole('button', { name: /delete trip and 1 unsent item/i });
      await armed();
      await userEvent.click(first);
      expect(n.unplaced.discard).toHaveBeenLastCalledWith('Trip', 1);
      const second = await screen.findByRole('button', { name: /delete trip and 3 unsent items/i });
      expect(second).not.toBe(first);
      expect(first).not.toBeInTheDocument();
      const buttons = within(second.parentElement as HTMLElement).getAllByRole('button');
      expect(buttons.map((b) => b.textContent)).toEqual([
        'Cancel',
        'Delete Trip and 3 unsent items',
      ]);
      expect(n.unplaced.discard).toHaveBeenCalledTimes(1);
      await armed();
      await userEvent.click(second);
      expect(n.unplaced.discard).toHaveBeenLastCalledWith('Trip', 3);
    });

    it('puts Cancel, never a button that deletes, where the first click landed', async () => {
      n.unplaced.items = [unplacedItem('Trip', { content: 1, placeable: false })];
      show();
      const idle = screen.getByRole('button', { name: /^delete trip$/i });
      const at = Array.from((idle.parentElement as HTMLElement).querySelectorAll('button')).indexOf(
        idle,
      );
      await userEvent.click(idle);
      const asked = screen.getByRole('button', { name: /^delete trip and 1 unsent item$/i });
      const buttons = within(asked.parentElement as HTMLElement).getAllByRole('button');
      expect(buttons[at]?.textContent).toBe('Cancel');
    });

    it('lists the items and sessions of an unplaced list in its line and its question', async () => {
      n.unplaced.items = [unplacedItem('Trip', { content: 0 })];
      show([fullList('Trip')]);
      expect(screen.getByRole('region', { name: "Couldn't be placed" })).toHaveTextContent(
        'It holds 3 items and 1 session',
      );
      await userEvent.click(screen.getByRole('button', { name: /^delete trip$/i }));
      expect(screen.getByRole('status')).toHaveTextContent(
        'It holds 3 items and 1 session, and all of it goes too',
      );
    });

    it('says only that it may come back when the server may hold the folder', async () => {
      n.unplaced.items = [unplacedItem('Trip', { reason: 'group_exists' })];
      show();
      await userEvent.click(screen.getByRole('button', { name: /^delete trip$/i }));
      const text = screen.getByRole('status').textContent;
      expect(text).toContain("can't tell whether the server has it");
      expect(text).not.toContain('cannot be brought back');
    });

    it('says the server already has a folder it holds, and that a delete does not remove it there', async () => {
      n.unplaced.items = [unplacedItem('Trip', { reason: 'group_exists', stored: true })];
      show();
      await userEvent.click(screen.getByRole('button', { name: /^delete trip$/i }));
      const text = screen.getByRole('status').textContent;
      expect(text).toContain('The server already has it');
      expect(text).not.toContain("can't tell");
    });

    it('shows a failed delete', async () => {
      n.unplaced.items = [unplacedItem('Trip')];
      n.unplaced.discard = vi.fn().mockRejectedValue(new Error('db closed'));
      show();
      await userEvent.click(screen.getByRole('button', { name: /^delete trip$/i }));
      await armed();
      await userEvent.click(screen.getByRole('button', { name: /delete trip/i }));
      expect(await screen.findByRole('alert')).toHaveTextContent('db closed');
    });
  });

  describe('work that could not be saved', () => {
    it('lists each refused row by folder name and reason', () => {
      n.quarantined.items = [aside('Groceries', { reason: 'unauthorized_group' })];
      show();
      const section = screen.getByRole('region', { name: "Work that couldn't be saved" });
      expect(section).toHaveTextContent('Groceries');
      expect(section).toHaveTextContent("You can't change that folder any more");
    });

    it('has one Try again, and shows how many were sent after the list empties', async () => {
      n.quarantined.items = [aside('Groceries'), aside('Trip')];
      n.quarantined.retry = vi.fn(async () => {
        n.quarantined.items = [];
        return 2;
      });
      show();
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(n.quarantined.retry).toHaveBeenCalledTimes(1);
      expect(await screen.findByText(/2 items sent again/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
      expect(screen.getByTestId('folder-notices')).toHaveFocus();
    });

    it('forgets the result when a new refusal arrives', async () => {
      n.quarantined.items = [aside('Groceries')];
      n.quarantined.retry = vi.fn(async () => {
        n.quarantined.items = [];
        return 1;
      });
      const { rerender } = show();
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText(/1 item sent again/i)).toBeInTheDocument();
      n.quarantined.items = [aside('Trip', { at: 9 })];
      rerender(<FolderNotices />);
      expect(screen.queryByText(/sent again/i)).not.toBeInTheDocument();
    });

    describe.each<[string, (at: number) => void]>([
      [
        'refused changes',
        (at) => {
          n.refused.changes = [{ ...refused('Trip', 'not_empty'), at }];
        },
      ],
      [
        'dropped changes',
        (at) => {
          n.dropped.changes = [{ ...dropped('Trip'), at }];
        },
      ],
      [
        'unplaced',
        (at) => {
          n.unplaced.items = [unplacedItem('Trip', { at })];
        },
      ],
      [
        'quarantined',
        (at) => {
          n.quarantined.items = [aside('Trip', { at })];
        },
      ],
    ])('a refusal arriving in %s', (_name, arrive) => {
      async function retried() {
        n.quarantined.items = [aside('Groceries')];
        n.quarantined.retry = vi.fn(async () => {
          n.quarantined.items = [];
          return 1;
        });
        const view = show();
        await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText(/1 item sent again/i)).toBeInTheDocument();
        return view;
      }

      it('clears the result of Try again', async () => {
        const { rerender } = await retried();
        arrive(9);
        rerender(<FolderNotices />);
        expect(screen.queryByText(/sent again/i)).not.toBeInTheDocument();
      });
    });

    it('keeps the result when an entry only leaves a list', async () => {
      n.unplaced.items = [unplacedItem('Trip')];
      n.quarantined.items = [aside('Groceries')];
      n.quarantined.retry = vi.fn(async () => {
        n.quarantined.items = [];
        return 2;
      });
      const { rerender } = show();
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText(/2 items sent again/i)).toBeInTheDocument();
      n.unplaced.items = [];
      rerender(<FolderNotices />);
      expect(screen.getByText(/2 items sent again/i)).toBeInTheDocument();
    });

    it('lets the result be dismissed on its own', async () => {
      n.quarantined.items = [aside('Groceries')];
      n.quarantined.retry = vi.fn(async () => {
        n.quarantined.items = [];
        return 1;
      });
      show();
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await userEvent.click(await screen.findByRole('button', { name: /dismiss the result/i }));
      expect(screen.queryByText(/sent again/i)).not.toBeInTheDocument();
      expect(screen.getByTestId('folder-notices')).toHaveFocus();
    });

    it('shows a failed Try again and runs once at a time', async () => {
      n.quarantined.items = [aside('Groceries')];
      let fail: (e: Error) => void = () => {};
      n.quarantined.retry = vi.fn(
        () =>
          new Promise<number>((_, reject) => {
            fail = reject;
          }),
      );
      show();
      const retry = screen.getByRole('button', { name: 'Try again' });
      await userEvent.click(retry);
      await userEvent.click(retry);
      expect(n.quarantined.retry).toHaveBeenCalledTimes(1);
      await act(async () => fail(new Error('offline')));
      expect(screen.getByRole('alert')).toHaveTextContent('offline');
    });

    it('discards a refused change and says only the change goes', async () => {
      n.quarantined.items = [aside('Groceries', { reason: 'unauthorized_group' })];
      n.quarantined.discard = vi.fn().mockResolvedValue(undefined);
      show();
      await userEvent.click(screen.getByRole('button', { name: /discard change to groceries/i }));
      expect(screen.getByRole('status')).toHaveTextContent(
        /All of your unsaved changes to Groceries go.*last saved version/i,
      );
      const confirm = screen.getByRole('button', { name: /discard change to groceries/i });
      expect(confirm).toHaveTextContent('Discard change to Groceries');
      await armed();
      await userEvent.click(confirm);
      expect(n.quarantined.discard).toHaveBeenCalledWith('folder', 'Groceries', 0);
    });

    it('deletes a new item and says the item goes', async () => {
      n.quarantined.items = [
        aside('Trip', { pendingCreate: { createId: 1, stamp: 's' }, content: 1 }),
      ];
      n.quarantined.discard = vi.fn().mockResolvedValue(undefined);
      show([fullList('Trip')]);
      await userEvent.click(screen.getByRole('button', { name: /^delete trip$/i }));
      expect(screen.getByRole('status')).toHaveTextContent(/never saved.*cannot be brought back/i);
      expect(screen.getByRole('status')).toHaveTextContent('It holds 3 items and 1 session');
      await armed();
      await userEvent.click(screen.getByRole('button', { name: /delete trip and 1 unsent item/i }));
      expect(n.quarantined.discard).toHaveBeenCalledWith('folder', 'Trip', 1);
    });

    it('names a list that is new here and its items in the line', () => {
      n.quarantined.items = [aside('Trip', { pendingCreate: { createId: 1, stamp: 's' } })];
      show([fullList('Trip')]);
      expect(screen.getByRole('region', { name: "Work that couldn't be saved" })).toHaveTextContent(
        'It holds 3 items and 1 session',
      );
    });

    it('says a writer who became a reader cannot change the folder any more', () => {
      n.quarantined.items = [aside('Groceries', { reason: 'unauthorized_group' })];
      show();
      expect(screen.getByTestId('folder-notices')).toHaveTextContent(
        "You can't change that folder any more",
      );
    });

    it('gives a settings change no folder wording', () => {
      n.quarantined.items = [aside('s1', { table: 'user_settings', reason: 'unauthorized_group' })];
      show();
      const text = screen.getByTestId('folder-notices').textContent;
      expect(text).toContain('your settings');
      expect(text).not.toMatch(/folder/i);
    });

    it('lists an unplaced and a quarantined item each in its own section', () => {
      n.unplaced.items = [unplacedItem('Trip')];
      n.quarantined.items = [aside('Groceries')];
      show();
      const placed = screen.getByRole('region', { name: "Couldn't be placed" });
      const other = screen.getByRole('region', { name: "Work that couldn't be saved" });
      expect(placed).not.toHaveTextContent('Groceries');
      expect(other).not.toHaveTextContent('Trip');
    });
  });
});
