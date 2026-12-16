import type { UseShareManagerResult } from '@jbroll/rowboat-sharing-react';
import { useRef } from 'react';

type Outcome = 'none' | 'ok' | 'failed';

/**
 * How the last finished load of the collaborators went. The manager clears its error when an invite
 * or a removal starts and keeps that action's own error through the load after it, so the error
 * alone doesn't tell. A load that succeeds always brings a new `collaborators` array.
 */
export function useLoadOutcome(
  open: boolean,
  { collaborators, accessBelow, loading, error }: UseShareManagerResult,
): Outcome {
  const last = useRef<{ outcome: Outcome; collaborators: unknown; error: Error | null }>({
    outcome: 'none',
    collaborators,
    error,
  });
  let { outcome } = last.current;
  if (!open) {
    outcome = 'none';
  } else if (!loading) {
    const newError = error !== null && error !== last.current.error;
    if (newError && accessBelow === null) outcome = 'failed';
    else if (collaborators !== last.current.collaborators) outcome = 'ok';
  }
  last.current = { outcome, collaborators, error };
  return outcome;
}
