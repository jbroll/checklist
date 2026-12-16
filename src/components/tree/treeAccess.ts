import { createContext, useContext } from 'react';
import type { FolderAccess } from '@/lib/folderAccess';

/** The access to the folder whose children are being rendered; null at the top level. */
export const FolderAccessContext = createContext<FolderAccess | null>(null);

export const useParentAccess = () => useContext(FolderAccessContext);

interface DragRules {
  /** Whether the folder being dragged may go into `destId` (null: the top level). */
  canDropOn: (destId: string | null) => boolean;
}

export const DragRulesContext = createContext<DragRules>({ canDropOn: () => true });
