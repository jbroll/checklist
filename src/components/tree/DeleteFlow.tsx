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

/**
 * Cancel comes before the button that deletes, so that the second click of a double click lands on
 * Cancel, both on the first question and on the one asked again behind a new button. Deleting takes the number of unsent items the person agreed to. When more would go, nothing is
 * deleted and the question is asked again with the new number, behind a new button, so that a
 * double click on the first cannot answer the second.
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
  const [asking, setAsking] = useState<number | null>(null);
  const { run: act, busy, error } = useAsyncAction();
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (asking !== null) cancel.current?.focus();
  }, [asking]);

  const attempt = async (agreed: number) => {
    let deleted = false;
    await act(async () => {
      try {
        await run(agreed);
        deleted = true;
      } catch (e) {
        if (!(e instanceof UnsentWorkError)) throw e;
        setAsking(e.count);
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
          onClick={() => (firstCount === null ? attempt(0) : setAsking(firstCount))}
        >
          {label}
        </Button>
      ) : (
        <div>
          <output className="block">{question(asking)}</output>
          <div className="flex gap-2">
            <Button ref={cancel} variant="secondary" size="sm" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              key={asking}
              variant="danger"
              size="sm"
              disabled={busy}
              onClick={() => attempt(asking)}
            >
              {confirmName(asking)}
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
