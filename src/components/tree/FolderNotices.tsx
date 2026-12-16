import { type ReactNode, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { refusalText } from '@/lib/refusalText';
import { itemsWithUnsentWork, unsentItems } from '@/lib/unsentText';
import {
  useDroppedChanges,
  useFolderTree,
  useQuarantined,
  useRefusedTreeChanges,
  useUnplaced,
} from '@/rowboat';
import { DeleteFlow } from './DeleteFlow';
import { PlaceControl } from './PlaceControl';

const GONE = "a folder that isn't available any more";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-b border-divider-secondary p-3 text-sm">
      <h2 className="font-medium text-content-primary">{title}</h2>
      {children}
    </section>
  );
}

const Failure = ({ message }: { message: string | null }) =>
  message && (
    <p role="alert" className="text-red-600">
      {message}
    </p>
  );

const deleteQuestion = (name: string, n: number) =>
  `Delete ${name}? It was never saved, so it cannot be brought back.${
    n > 0 ? ` ${itemsWithUnsentWork(n)} go with it.` : ''
  }`;

const deleteName = (name: string, n: number) =>
  n > 0 ? `Delete ${name} and ${unsentItems(n)}` : `Delete ${name}`;

function droppedText(name: string, columns: string[], reason: string): string {
  const what = columns.includes('__created')
    ? `The new item ${name}`
    : columns.includes('__deleted')
      ? `Deleting ${name}`
      : `Your change to ${name}`;
  return `${what} was given up on: ${refusalText(reason)}. It may have been saved anyway.`;
}

/** What was refused, given up on or set aside, each with what the person can do about it. */
export function FolderNotices() {
  const unplaced = useUnplaced('folder');
  const quarantined = useQuarantined();
  const refused = useRefusedTreeChanges();
  const dropped = useDroppedChanges();
  const { byId } = useFolderTree('folder');
  const region = useRef<HTMLDivElement>(null);
  const dismiss = useAsyncAction();
  const retry = useAsyncAction();
  const [resent, setResent] = useState<number | null>(null);

  const nameOf = (table: string, id: string) =>
    table === 'folder' ? (byId(id)?.name ?? GONE) : 'your settings';
  const focusNotices = () => region.current?.focus();
  const changes = refused.changes.length + dropped.changes.length;

  return (
    <div ref={region} data-testid="folder-notices" aria-live="polite" tabIndex={-1}>
      {changes > 0 && (
        <Section title="Changes that didn't go through">
          <ul>
            {refused.changes.map((c) => (
              <li key={`r:${c.table}:${c.id}`}>
                Your change to {nameOf(c.table, c.id)} was undone: {refusalText(c.reason)}.
              </li>
            ))}
            {dropped.changes.map((c) => (
              <li key={`d:${c.table}:${c.id}`}>
                {droppedText(nameOf(c.table, c.id), c.columns, c.reason)}
              </li>
            ))}
          </ul>
          <Button
            variant="secondary"
            size="sm"
            disabled={dismiss.busy}
            onClick={async () => {
              if (
                await dismiss.run(
                  async () => void (await Promise.all([refused.clear(), dropped.clear()])),
                )
              )
                focusNotices();
            }}
          >
            Dismiss
          </Button>
          <Failure message={dismiss.error} />
        </Section>
      )}

      {unplaced.items.length > 0 && (
        <Section title="Couldn't be placed">
          <ul>
            {unplaced.items.map((item) => {
              const name = nameOf(item.table, item.id);
              return (
                <li key={item.id} className="py-1">
                  <p>
                    {name} could not be saved: {refusalText(item.reason)}.
                    {item.content > 0 && ` ${itemsWithUnsentWork(item.content)} are in it.`}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {item.placeable && (
                      <PlaceControl
                        id={item.id}
                        name={name}
                        place={(parentId) => unplaced.place(item.id, parentId)}
                        onDone={focusNotices}
                      />
                    )}
                    <DeleteFlow
                      label="Delete"
                      name={`Delete ${name}`}
                      firstCount={item.content}
                      question={(n) => deleteQuestion(name, n)}
                      confirmName={(n) => deleteName(name, n)}
                      run={(agreed) => unplaced.discard(item.id, agreed)}
                      onDone={focusNotices}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {quarantined.items.length > 0 && (
        <Section title="Work that couldn't be saved">
          <ul>
            {quarantined.items.map((item) => {
              const name = nameOf(item.table, item.id);
              const isNew = item.pendingCreate !== undefined;
              return (
                <li key={`${item.table}:${item.id}`} className="py-1">
                  <p>
                    {isNew ? `${name} is new and` : `Changes to ${name}`} could not be saved:{' '}
                    {refusalText(item.reason)}.
                  </p>
                  <DeleteFlow
                    label={isNew ? 'Delete' : 'Discard change'}
                    name={isNew ? `Delete ${name}` : `Discard change to ${name}`}
                    firstCount={item.content}
                    question={(n) =>
                      isNew
                        ? deleteQuestion(name, n)
                        : `Discard your change to ${name}? Only this change goes. The folder stays as it is.`
                    }
                    confirmName={(n) => (isNew ? deleteName(name, n) : `Discard change to ${name}`)}
                    run={(agreed) => quarantined.discard(item.table, item.id, agreed)}
                    onDone={focusNotices}
                  />
                </li>
              );
            })}
          </ul>
          <Button
            variant="secondary"
            size="sm"
            disabled={retry.busy}
            onClick={() => retry.run(async () => setResent(await quarantined.retry()))}
          >
            Try again
          </Button>
          {resent !== null && (
            <p>
              {resent} {resent === 1 ? 'item' : 'items'} sent again.
            </p>
          )}
          <Failure message={retry.error} />
        </Section>
      )}
    </div>
  );
}
