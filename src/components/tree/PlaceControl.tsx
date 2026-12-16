import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { isTemplateFolder } from '@/hooks';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { useFolderAccess } from '@/hooks/useFolderAccess';
import { useFolderRole, useFolderTree } from '@/rowboat';
import { toTreeNodes } from './treeNodes';
import type { TreeNode } from './treeTypes';

const TOP_LEVEL = '';

function DestinationOption({ node }: { node: TreeNode }) {
  const access = useFolderAccess(node.folder.id);
  const role = useFolderRole('folder', node.folder.id);
  const unsent = role !== undefined && role.role === null && !role.isOwner;
  if (isTemplateFolder(node.folder) || node.lost || unsent || !access.known || !access.write)
    return null;
  return <option value={node.folder.id}>{'  '.repeat(node.level) + node.folder.name}</option>;
}

const flatten = (nodes: TreeNode[]): TreeNode[] =>
  nodes.flatMap((node) => [node, ...flatten(node.children)]);

interface PlaceControlProps {
  /** Every set-aside folder: the server takes nothing into these or below them. */
  setAside: string[];
  name: string;
  place: (parentId: string | null) => Promise<void>;
  onDone: () => void;
}

/** A choice of where to put a set-aside folder: a folder the person writes, or the top level. */
export function PlaceControl({ setAside, name, place, onDone }: PlaceControlProps) {
  const [open, setOpen] = useState(false);
  const [parent, setParent] = useState(TOP_LEVEL);
  const { run, busy, error } = useAsyncAction();
  const { mine, shared, byId } = useFolderTree('folder');

  const placeOrExplain = (to: string) =>
    place(to === TOP_LEVEL ? null : to).catch((e: unknown) => {
      console.error(e);
      throw new Error(
        `${name} couldn't be moved there. Choose another folder, or try again later.`,
      );
    });

  const destinations = useMemo(() => {
    const tops = setAside.flatMap((id) => byId(id) ?? []);
    const below = new Set(flatten(toTreeNodes(tops, true)).map((n) => n.folder.id));
    return flatten(toTreeNodes([...mine, ...shared], false)).filter((n) => !below.has(n.folder.id));
  }, [mine, shared, byId, setAside]);

  if (!open)
    return (
      <Button
        variant="secondary"
        size="sm"
        aria-label={`Choose a folder for ${name}`}
        onClick={() => setOpen(true)}
      >
        Choose a folder
      </Button>
    );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label={`Folder for ${name}`}
        value={parent}
        onChange={(e) => setParent(e.target.value)}
        className="rounded border border-divider-primary bg-surface-elevated px-2 py-1"
      >
        <option value={TOP_LEVEL}>Top level</option>
        {destinations.map((node) => (
          <DestinationOption key={node.folder.id} node={node} />
        ))}
      </select>
      <Button
        size="sm"
        aria-label={`Move ${name} here`}
        disabled={busy}
        onClick={async () => {
          if (await run(() => placeOrExplain(parent))) onDone();
        }}
      >
        Move here
      </Button>
      <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
        Cancel
      </Button>
      {error && (
        <p role="alert" className="w-full text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
