import { useDroppable } from '@dnd-kit/core';
import { useContext } from 'react';
import { cn } from '@/lib/utils';
import { DragRulesContext, useParentAccess } from './treeAccess';

interface ReorderDropZoneProps {
  id: string;
  beforeItemId?: string; // ID of the item this zone is before
  afterItemId?: string; // ID of the item this zone is after
  parentId?: string; // Parent folder ID for context (folder reordering)
  parentPath?: string; // Parent path for context (template item reordering)
  isDragging: boolean;
  /** Takes the strip's room when nothing is dragged too, so that the rows don't shift. */
  keepSpace?: boolean;
}

/**
 * A thin drop target between rows, for reordering. Rows that shift when a drag starts leave the
 * dragged copy below the pointer, by the height of every strip above, and the drop follows the copy.
 */
export function ReorderDropZone({
  id,
  beforeItemId,
  afterItemId,
  parentId,
  parentPath,
  isDragging,
  keepSpace = false,
}: ReorderDropZoneProps) {
  const parentAccess = useParentAccess();
  const { canDropOn } = useContext(DragRulesContext);
  const refused = (parentAccess !== null && !parentAccess.write) || !canDropOn(parentId ?? null);
  const { isOver: over, setNodeRef } = useDroppable({
    id,
    data: {
      type: 'reorder-zone',
      beforeItemId,
      afterItemId,
      parentId,
      parentPath,
      refused,
    },
  });

  const isOver = over && !refused;

  if (!isDragging) return keepSpace ? <div className="h-1" /> : null;

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'relative transition-all',
        'h-1',
        isOver && 'h-3 bg-green-200 border-y-2 border-green-500',
      )}
    >
      {/* Visual indicator on hover */}
      {isOver && (
        <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 h-1 bg-green-500 rounded-full" />
      )}
    </div>
  );
}
