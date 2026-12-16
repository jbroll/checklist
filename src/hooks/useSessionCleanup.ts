import { useEffect, useRef } from 'react';
import { useFolderTree, usePort, useRowboat } from '@/rowboat';
import { listsIn } from '@/services/folderRows';
import { runCleanupIfNeeded } from '@/services/sessionCleanupService';

/** Starts the retention cleanup once, when Rowboat knows which lists are the person's own. */
export function useSessionCleanup(): void {
  const g = useRowboat();
  const { author } = usePort();
  const { mine, ready } = useFolderTree('folder');
  const started = useRef(false);
  useEffect(() => {
    if (!author || !ready || started.current) return;
    started.current = true;
    runCleanupIfNeeded(g, new Set(listsIn(mine).map((list) => list.id)));
  }, [g, author, ready, mine]);
}
