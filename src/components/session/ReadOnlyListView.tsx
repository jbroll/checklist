import { useMemo } from 'react';
import type { FolderAccess } from '@/lib/folderAccess';
import { useSortMode } from '@/lib/sortPreference';
import type { FolderRow } from '@/schema/folder';
import { buildItemTree, type ItemTreeNode } from '@/utils/itemTreeHelpers';

type Item = FolderRow['items'][number];

function Branch({ nodes }: { nodes: ItemTreeNode<Item>[] }) {
  return (
    <ul className="pl-4">
      {nodes.map(({ item, children }) => (
        <li key={item.id} className="py-0.5">
          <span
            className={item.type === 'category' ? 'font-medium text-content-primary' : undefined}
          >
            {item.name}
          </span>
          {item.defaultQuantity && (
            <span className="text-sm text-content-tertiary"> ({item.defaultQuantity})</span>
          )}
          <Branch nodes={children} />
        </li>
      ))}
    </ul>
  );
}

function accessText(access: FolderAccess): string | null {
  if (!access.known) return "Your access to this list isn't known yet.";
  return access.write ? null : 'Read-only: you can see this list but not change it.';
}

/** The items of a list with no session, for a reader or while the person's role is unknown. */
export function ReadOnlyListView({
  template,
  access,
  onBack,
}: {
  template: FolderRow;
  access: FolderAccess;
  onBack: () => void;
}) {
  const { sortMode } = useSortMode();
  const tree = useMemo(() => buildItemTree(template.items, sortMode), [template.items, sortMode]);
  return (
    <div className="h-screen bg-surface-secondary p-3 sm:p-4 lg:p-6 flex flex-col">
      <div className="mx-auto max-w-full sm:max-w-3xl lg:max-w-4xl w-full flex-1 flex flex-col min-h-0 rounded-lg border border-divider-primary bg-surface-elevated">
        <div className="flex items-center gap-3 border-b border-divider-primary p-3 sm:p-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold text-content-primary sm:text-xl">
              {template.name}
            </h1>
            <p className="text-sm text-content-secondary">{accessText(access)}</p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="rounded bg-green-600 px-4 py-2 text-base text-white hover:bg-green-700 min-h-[44px]"
          >
            Done
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {tree.length === 0 ? (
            <p className="text-center text-content-tertiary">No items in this list yet.</p>
          ) : (
            <Branch nodes={tree} />
          )}
        </div>
      </div>
    </div>
  );
}
