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
}

/**
 * ReorderDropZone - Thin drop zone between items for reordering
 *
 * This component creates a subtle drop target between items that becomes
 * interactive during drag operations. It uses existing spacing to avoid
 * layout shifts.
 */
export function ReorderDropZone({
  id,
  beforeItemId,
  afterItemId,
  parentId,
  parentPath,
  isDragging,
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

  // Only show during drag operations
  if (!isDragging) {
    return null;
  }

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
