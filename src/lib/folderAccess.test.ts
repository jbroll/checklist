import { describe, expect, it } from 'vitest';
import { folderAccess } from './folderAccess';

const role = (r: 'reader' | 'writer' | 'admin' | null, isOwner = false, lost = false) => ({
  role: r,
  isOwner,
  lost,
});

describe('folderAccess', () => {
  it.each([
    ['a reader', role('reader'), { write: false, share: false, owner: false }],
    ['a writer', role('writer'), { write: true, share: false, owner: false }],
    ['an admin', role('admin'), { write: true, share: true, owner: false }],
    ['the owner', role('admin', true), { write: true, share: true, owner: true }],
    ['an unknown role', undefined, { write: true, share: true, owner: true }],
    [
      'an unsent item that cannot be saved',
      role(null),
      { write: true, share: false, owner: false },
    ],
    ['a lost folder', role('writer', false, true), { write: false, share: false, owner: false }],
    [
      'a lost folder of the owner',
      role('admin', true, true),
      { write: false, share: false, owner: false },
    ],
  ])('%s', (_name, input, expected) => {
    expect(folderAccess(input)).toEqual(expected);
  });
});
