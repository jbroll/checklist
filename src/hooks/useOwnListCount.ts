import { useMemo } from 'react';
import { useFolderTree } from '@/rowboat';
import { countLists } from '@/services/folderRows';

/** Lists in the account's own tree, or null until Rowboat knows which folders are the account's. */
export function useOwnListCount(): number | null {
  const { mine, ready } = useFolderTree('folder');
  return useMemo(() => (ready ? countLists(mine) : null), [ready, mine]);
}
