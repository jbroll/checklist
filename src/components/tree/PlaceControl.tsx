import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { isTemplateFolder } from '@/hooks';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { useFolderAccess } from '@/hooks/useFolderAccess';
import { useFolderTree } from '@/rowboat';
import { toTreeNodes } from './treeNodes';
import type { TreeNode } from './treeTypes';

const TOP_LEVEL = '';

function DestinationOption({ node }: { node: TreeNode }) {
  const access = useFolderAccess(node.folder.id);
  if (isTemplateFolder(node.folder) || node.lost || !access.known || !access.write) return null;
  return <option value={node.folder.id}>{'  '.repeat(node.level) + node.folder.name}</option>;
}

const flatten = (nodes: TreeNode[]): TreeNode[] =>
  nodes.flatMap((node) => [node, ...flatten(node.children)]);

interface PlaceControlProps {
  /** The set-aside folder, which can't go into itself or anything below it. */
  id: string;
  name: string;
  place: (parentId: string | null) => Promise<void>;
  onDone: () => void;
}

/** A choice of where to put a set-aside folder: a folder the person writes, or the top level. */
export function PlaceControl({ id, name, place, onDone }: PlaceControlProps) {
  const [open, setOpen] = useState(false);
  const [parent, setParent] = useState(TOP_LEVEL);
  const { run, busy, error } = useAsyncAction();
  const { mine, shared, byId } = useFolderTree('folder');

  const destinations = useMemo(() => {
    const self = byId(id);
    const below = new Set(flatten(toTreeNodes(self ? [self] : [], true)).map((n) => n.folder.id));
    return flatten(toTreeNodes([...mine, ...shared], false)).filter((n) => !below.has(n.folder.id));
  }, [mine, shared, byId, id]);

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
          if (await run(() => place(parent === TOP_LEVEL ? null : parent))) onDone();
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
