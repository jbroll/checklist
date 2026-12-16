import { useCallback, useEffect, useRef } from 'react';
import { useFolderAccess } from '@/hooks/useFolderAccess';
import type { FolderAccess } from '@/lib/folderAccess';
import type { NavState } from '@/lib/useNavigationHistory';
import { useRowboat } from '@/rowboat';
import * as sessionService from '@/services/sessionService';

/**
 * Finds the session a list opens on. One is created only for a person known to be a writer, because
 * a reader's would be refused. A list opened without one goes on to its session screen once the
 * role arrives and allows it.
 */
export function useOpenList(navState: NavState, replaceState: (state: NavState) => void) {
  const g = useRowboat();
  // A second tap or effect run joins the creation in progress, so a list never gets two.
  const creating = useRef(new Map<string, Promise<string>>());

  const sessionFor = useCallback(
    async (listId: string, access: FolderAccess): Promise<string | null> => {
      const running = creating.current.get(listId);
      if (running) return running;
      const sessions = sessionService.getSessions(g, listId).filter((s) => !s.archived);
      if (sessions.length > 0)
        return sessions.reduce((a, b) => (b.createdAt > a.createdAt ? b : a)).id;
      if (!access.known || !access.write) return null;
      const created = sessionService
        .createSession(g, listId)
        .finally(() => creating.current.delete(listId));
      creating.current.set(listId, created);
      return created;
    },
    [g],
  );

  const waitingId =
    navState.view === 'session' && navState.sessionId === null ? navState.templateId : null;
  const access = useFolderAccess(waitingId);
  useEffect(() => {
    if (waitingId === null || !access.known || !access.write) return;
    let left = false;
    void sessionFor(waitingId, access).then((sessionId) => {
      if (!left) replaceState({ view: 'session', templateId: waitingId, sessionId });
    });
    return () => {
      left = true;
    };
  }, [waitingId, access, sessionFor, replaceState]);

  return { sessionFor, access };
}
