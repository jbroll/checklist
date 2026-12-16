import { describe, expect, it } from 'vitest';
import { canRemoveFolder, type FolderAccess, folderAccess } from './folderAccess';

const role = (r: 'reader' | 'writer' | 'admin' | null, isOwner = false, lost = false) => ({
  role: r,
  isOwner,
  lost,
});

describe('folderAccess', () => {
  it.each([
    ['a reader', role('reader'), { write: false, share: false, owner: false, known: true }],
    ['a writer', role('writer'), { write: true, share: false, owner: false, known: true }],
    ['an admin', role('admin'), { write: true, share: true, owner: false, known: true }],
    ['the owner', role('admin', true), { write: true, share: true, owner: true, known: true }],
    ['an unknown role', undefined, { write: true, share: true, owner: true, known: false }],
    [
      'an unsent item that cannot be saved',
      role(null),
      { write: true, share: false, owner: false, known: true },
    ],
    [
      'a lost folder',
      role('writer', false, true),
      { write: false, share: false, owner: false, known: true },
    ],
    [
      'a lost folder of the owner',
      role('admin', true, true),
      { write: false, share: false, owner: false, known: true },
    ],
  ])('%s', (_name, input, expected) => {
    expect(folderAccess(input)).toEqual(expected);
  });
});

describe('canRemoveFolder', () => {
  const at = (r: 'reader' | 'writer' | 'admin' | null, isOwner = false, lost = false) =>
    folderAccess({ role: r, isOwner, lost });
  const writable = at('writer');

  it.each<[string, FolderAccess, FolderAccess | null, boolean]>([
    ['a writer on a shared top-level folder', at('writer'), null, false],
    ['an admin on a shared top-level folder', at('admin'), null, false],
    ['a writer on a folder inside it', at('writer'), writable, true],
    [
      'an item shared directly under a parent the person only reads',
      at('writer'),
      at('reader'),
      false,
    ],
    ['an unknown role', folderAccess(undefined), null, false],
    [
      'a known role under a parent whose role is unknown',
      at('writer'),
      folderAccess(undefined),
      false,
    ],
    ['the owner at the top level', at('admin', true), null, true],
    ['the owner inside their own folder', at('admin', true), at('admin', true), true],
    ['a lost folder under a writable parent', at('writer', false, true), writable, false],
  ])('%s', (_name, access, parent, expected) => {
    expect(canRemoveFolder(access, parent)).toBe(expected);
  });
});
