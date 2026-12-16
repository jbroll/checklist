import type { FolderRole } from '@/rowboat';

export interface FolderAccess {
  /** Create, rename, archive, delete and edit items and sessions. */
  write: boolean;
  share: boolean;
  /** May change the top level, which only the owner of a tree does. */
  owner: boolean;
}

const READER: FolderAccess = { write: false, share: false, owner: false };
const WRITER: FolderAccess = { write: true, share: false, owner: false };
const ADMIN: FolderAccess = { write: true, share: true, owner: false };
const OWNER: FolderAccess = { write: true, share: true, owner: true };

/** A refused change is kept, so an unknown role leaves every action available. */
export function folderAccess(role: FolderRole | undefined): FolderAccess {
  if (role === undefined) return OWNER;
  if (role.lost) return READER;
  if (role.isOwner) return OWNER;
  if (role.role === 'admin') return ADMIN;
  if (role.role === 'reader') return READER;
  return WRITER;
}

export const OPEN_ACCESS = OWNER;
