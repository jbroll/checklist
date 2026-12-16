import { type FolderAccess, folderAccess, OPEN_ACCESS } from '@/lib/folderAccess';
import { useFolderRole } from '@/rowboat';

/** What the person may do in a folder; `null` is no folder, where everything is allowed. */
export function useFolderAccess(id: string | null): FolderAccess {
  // An empty id names no row, so the hook answers undefined for it.
  const role = useFolderRole('folder', id ?? '');
  return id === null ? OPEN_ACCESS : folderAccess(role);
}
