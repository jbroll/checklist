import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { UnsentWorkError } from '@/rowboat';

interface DeleteFlowProps {
  label: string;
  /** Accessible name of the first button, which names the folder. */
  name: string;
  /** How many items with unsent work the first question names; null runs with none agreed and asks only if there are some. */
  firstCount: number | null;
  question: (count: number) => string;
  /** The text of the button that deletes, naming the folder. */
  confirmName: (count: number) => string;
  run: (agreed: number) => Promise<void>;
  onDone?: () => void;
}

const ARM_AFTER_MS = 1000;

/**
 * Deleting takes the number of unsent items the person agreed to. When more would go, nothing is
 * deleted and the question is asked again. Each question's delete button waits a second before it
 * works, so a double click on the one before cannot answer it, wherever the button lands.
 */
export function DeleteFlow({
  label,
  name,
  firstCount,
  question,
  confirmName,
  run,
  onDone,
}: DeleteFlowProps) {
  const [asking, setAsking] = useState<{ count: number; id: number } | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const asked = useRef(0);
  const { run: act, busy, error } = useAsyncAction();
  const cancel = useRef<HTMLButtonElement>(null);

  const ask = (count: number) => setAsking({ count, id: ++asked.current });

  const askId = asking?.id;
  useEffect(() => {
    if (askId === undefined) return;
    cancel.current?.focus();
    const timer = setTimeout(() => setArmed(askId), ARM_AFTER_MS);
    return () => clearTimeout(timer);
  }, [askId]);

  const attempt = async (agreed: number) => {
    let deleted = false;
    await act(async () => {
      try {
        await run(agreed);
        deleted = true;
      } catch (e) {
        if (!(e instanceof UnsentWorkError)) throw e;
        ask(e.count);
      }
    });
    if (deleted) onDone?.();
  };

  return (
    <>
      {asking === null ? (
        <Button
          variant="secondary"
          size="sm"
          aria-label={name}
          disabled={busy}
          onClick={() => (firstCount === null ? attempt(0) : ask(firstCount))}
        >
          {label}
        </Button>
      ) : (
        <div>
          <output className="block">{question(asking.count)}</output>
          <div className="flex flex-wrap gap-2">
            <Button ref={cancel} variant="secondary" size="sm" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              key={asking.id}
              variant="danger"
              size="sm"
              className="h-auto min-h-10 whitespace-normal break-words text-left"
              disabled={busy || armed !== asking.id}
              onClick={() => attempt(asking.count)}
            >
              {confirmName(asking.count)}
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
    </>
  );
}
