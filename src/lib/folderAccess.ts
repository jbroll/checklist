import type { FolderRole } from '@/rowboat';

export interface FolderAccess {
  /** Create, rename, archive, delete and edit items and sessions. */
  write: boolean;
  share: boolean;
  /** May change the top level, which only the owner of a tree does. */
  owner: boolean;
  /** False while the role is not known and the other fields are only a default. */
  known: boolean;
}

const READER: FolderAccess = { write: false, share: false, owner: false, known: true };
const WRITER: FolderAccess = { write: true, share: false, owner: false, known: true };
const ADMIN: FolderAccess = { write: true, share: true, owner: false, known: true };
const OWNER: FolderAccess = { write: true, share: true, owner: true, known: true };
const UNKNOWN: FolderAccess = { ...OWNER, known: false };

/**
 * An unknown role leaves every action the person can choose available, because the server's refusal
 * is shown to them. A write they didn't choose must check `known` too.
 */
export function folderAccess(role: FolderRole | undefined): FolderAccess {
  if (role === undefined) return UNKNOWN;
  if (role.lost) return READER;
  if (role.isOwner) return OWNER;
  if (role.role === 'admin') return ADMIN;
  if (role.role === 'reader') return READER;
  return WRITER;
}

export const OPEN_ACCESS = OWNER;

/**
 * Removing a folder removes what is in it first, and the server then refuses the folder unless the
 * person writes its parent (at the top level, owns the tree). So it needs a role that is known:
 * a refusal would leave the contents gone.
 */
export function canRemoveFolder(access: FolderAccess, parent: FolderAccess | null): boolean {
  if (!access.known || !access.write) return false;
  return parent === null ? access.owner : parent.known && parent.write;
}
