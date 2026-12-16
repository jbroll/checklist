const count = (n: number, noun: string, plural = `${noun}s`) => `${n} ${n === 1 ? noun : plural}`;

export const unsentItems = (n: number) => count(n, 'unsent item');

export const itemsWithUnsentWork = (n: number) =>
  `${count(n, 'item')} with work that was never saved`;

/** Removing a lost folder counts the folder and list rows that hold work, not the items inside them. */
export const listsWithUnsentWork = (n: number) =>
  `${count(n, 'folder or list', 'folders or lists')} with work that was never saved`;

/** What a list holds, such as "3 items and 1 session"; null for a folder or an empty list. */
export function listHolds(row: {
  items: { type: string; archived?: boolean }[];
  sessions: unknown[];
}): string | null {
  const parts = [
    count(row.items.filter((i) => i.type === 'item' && !i.archived).length, 'item'),
    count(row.sessions.length, 'session'),
  ].filter((p) => !p.startsWith('0 '));
  return parts.length === 0 ? null : parts.join(' and ');
}
