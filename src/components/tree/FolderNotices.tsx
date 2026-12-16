import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { refusalText } from '@/lib/refusalText';
import { itemsWithUnsentWork, listHolds, unsentItems } from '@/lib/unsentText';
import {
  useDroppedChanges,
  useFolderTree,
  useQuarantined,
  useRefusedTreeChanges,
  useUnplaced,
} from '@/rowboat';
import { parseFolderRow } from '@/schema/folderData';
import { DeleteFlow } from './DeleteFlow';
import { PlaceControl } from './PlaceControl';

const GONE = "a folder that isn't available any more";

/** The server holds none of a new folder refused for these, so a discard cannot be undone. */
const NEVER_SAVED = new Set(['not_writer', 'parent_gone', 'id_taken']);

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

type Fate = 'never' | 'stored' | 'unsure';

const FATE_TEXT: Record<Fate, string> = {
  never: 'It was never saved, so it cannot be brought back.',
  stored:
    'The server already has it, so deleting it here does not delete it there. It comes back here when you can read it.',
  unsure:
    "This device can't tell whether the server has it. If it does, it stays there and comes back here when you can read it.",
};

const fateOf = (e: { stored?: true; reason: string }): Fate =>
  e.stored ? 'stored' : NEVER_SAVED.has(e.reason) ? 'never' : 'unsure';

const deleteQuestion = (name: string, holds: string | null, fate: Fate, n: number) =>
  [
    `Delete ${name}?`,
    holds && `It holds ${holds}, and all of it goes too.`,
    FATE_TEXT[fate],
    n > 0 && `${itemsWithUnsentWork(n)} ${n === 1 ? 'goes' : 'go'} with it.`,
  ]
    .filter(Boolean)
    .join(' ');

const deleteName = (name: string, n: number) =>
  n > 0 ? `Delete ${name} and ${unsentItems(n)}` : `Delete ${name}`;

const discardQuestion = (name: string) =>
  `Discard changes to ${name}? All of your unsaved changes to ${name} go, and it goes back to its last saved version.`;

/**
 * A dropped change is never sent again. The record doesn't say whether this device still has it, so
 * the text doesn't either. `__row` only marks that the row is gone.
 */
function droppedText(
  name: string,
  { columns, reason, table }: { columns: string[]; reason: string; table: string },
): string {
  const what = columns.includes('__created')
    ? `The new item ${name}`
    : columns.includes('__deleted')
      ? `Deleting ${name}`
      : `Your change to ${name}`;
  const said = `${what} was given up on: ${refusalText(reason, table)}.`;
  if (columns.every((c) => c === '__deleted' || c === '__row')) return said;
  return `${said} Your changes to it that weren't saved yet won't be saved and may already be gone from this device.`;
}

const entryKey = (e: { table: string; id: string; at: number }) => `${e.table}:${e.id}:${e.at}`;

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
  const [resent, setResent] = useState<{ count: number; keys: Set<string> } | null>(null);

  const keys = useMemo(
    () => [
      ...refused.changes.map((c) => `r:${entryKey(c)}`),
      ...dropped.changes.map((c) => `d:${entryKey(c)}`),
      ...unplaced.items.map((e) => `u:${entryKey(e)}`),
      ...quarantined.items.map((e) => `q:${entryKey(e)}`),
    ],
    [refused.changes, dropped.changes, unplaced.items, quarantined.items],
  );
  useEffect(() => {
    if (resent && keys.some((k) => !resent.keys.has(k))) setResent(null);
  }, [resent, keys]);

  const rowOf = (table: string, id: string) => {
    const node = table === 'folder' ? byId(id) : undefined;
    if (!node) return undefined;
    const { children: _children, lost: _lost, ...raw } = node;
    return parseFolderRow(raw);
  };
  const nameOf = (table: string, id: string) =>
    table === 'folder' ? (rowOf(table, id)?.name ?? GONE) : 'your settings';
  const holdsOf = (table: string, id: string) => {
    const row = rowOf(table, id);
    return row ? listHolds(row) : null;
  };
  const focusNotices = () => region.current?.focus();
  const changes = refused.changes.length + dropped.changes.length;
  const newlyAside = quarantined.items.filter((e) => e.pendingCreate !== undefined);
  const setAside = [...unplaced.items, ...newlyAside].map((e) => e.id);

  return (
    <div ref={region} data-testid="folder-notices" aria-live="polite" tabIndex={-1}>
      {changes > 0 && (
        <Section title="Changes that didn't go through">
          <ul>
            {refused.changes.map((c) => (
              <li key={`r:${c.table}:${c.id}`}>
                Your change to {nameOf(c.table, c.id)} was undone: {refusalText(c.reason, c.table)}.
              </li>
            ))}
            {dropped.changes.map((c) => (
              <li key={`d:${c.table}:${c.id}`}>{droppedText(nameOf(c.table, c.id), c)}</li>
            ))}
          </ul>
          <Button
            variant="secondary"
            size="sm"
            disabled={dismiss.busy}
            onClick={async () => {
              const ok = await dismiss.run(
                async () => void (await Promise.all([refused.clear(), dropped.clear()])),
              );
              if (ok) {
                setResent(null);
                focusNotices();
              }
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
              const holds = holdsOf(item.table, item.id);
              return (
                <li key={item.id} className="py-1">
                  <p>
                    {name} could not be saved: {refusalText(item.reason, item.table)}.
                    {holds && ` It holds ${holds}.`}
                    {item.content > 0 &&
                      ` ${itemsWithUnsentWork(item.content)} ${item.content === 1 ? 'is' : 'are'} in it.`}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {item.placeable && (
                      <PlaceControl
                        setAside={setAside}
                        name={name}
                        place={(parentId) => unplaced.place(item.id, parentId)}
                        onDone={focusNotices}
                      />
                    )}
                    <DeleteFlow
                      label="Delete"
                      name={`Delete ${name}`}
                      firstCount={item.content}
                      question={(n) => deleteQuestion(name, holds, fateOf(item), n)}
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
              const holds = holdsOf(item.table, item.id);
              const isNew = item.pendingCreate !== undefined;
              return (
                <li key={`${item.table}:${item.id}`} className="py-1">
                  <p>
                    {isNew ? `${name} is new and` : `Changes to ${name}`} could not be saved:{' '}
                    {refusalText(item.reason, item.table)}.{isNew && holds && ` It holds ${holds}.`}
                  </p>
                  <DeleteFlow
                    label={isNew ? 'Delete' : 'Discard change'}
                    name={isNew ? `Delete ${name}` : `Discard change to ${name}`}
                    firstCount={item.content}
                    question={(n) =>
                      isNew ? deleteQuestion(name, holds, fateOf(item), n) : discardQuestion(name)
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
            onClick={async () => {
              const sent = new Set(keys);
              const ok = await retry.run(async () =>
                setResent({ count: await quarantined.retry(), keys: sent }),
              );
              if (ok) focusNotices();
            }}
          >
            Try again
          </Button>
          <Failure message={retry.error} />
        </Section>
      )}

      {resent && (
        <p className="flex items-center gap-2 p-3 text-sm">
          {resent.count} {resent.count === 1 ? 'item' : 'items'} sent again.
          <Button
            variant="secondary"
            size="sm"
            aria-label="Dismiss the result of Try again"
            onClick={() => {
              setResent(null);
              focusNotices();
            }}
          >
            Dismiss
          </Button>
        </p>
      )}
    </div>
  );
}
