import { describe, expect, it } from 'vitest';
import { listHolds } from './unsentText';

const item = (type: string, archived = false) => ({ type, archived });

describe('listHolds', () => {
  it('counts items that are not archived, and leaves out category headings', () => {
    const items = [item('item'), item('item', true), item('category'), item('item')];
    expect(listHolds({ items, sessions: [] })).toBe('2 items');
  });

  it('counts every session, archived ones too, which the tree still shows', () => {
    expect(listHolds({ items: [], sessions: [{ archived: true }, { archived: false }] })).toBe(
      '2 sessions',
    );
  });

  it('says nothing for a list with only archived items', () => {
    expect(listHolds({ items: [item('item', true)], sessions: [] })).toBeNull();
  });

  it('uses the singular', () => {
    expect(listHolds({ items: [item('item')], sessions: [{}] })).toBe('1 item and 1 session');
  });
});
