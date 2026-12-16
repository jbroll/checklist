import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Archive, ArchiveX, Folder, MoreVertical, Pencil, Share2, Trash2 } from 'lucide-react';
import { lazy, memo, Suspense, useContext, useEffect, useState } from 'react';
import { ListIcon } from '@/components/ui/BrandIcon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { isTemplateFolder } from '@/hooks';
import { useFolderAccess } from '@/hooks/useFolderAccess';
import { useDialog } from '@/lib/dialog-context';
import { canRemoveFolder, type FolderAccess } from '@/lib/folderAccess';
import type { FolderRow } from '@/schema/folder';
import { IndentedRow } from './IndentedRow';
import { LostFolderNotice } from './LostFolderNotice';
import { DragRulesContext, FolderAccessContext, useParentAccess } from './treeAccess';

const ShareDialog = lazy(() =>
  import('@/components/sharing/ShareDialog').then((m) => ({ default: m.ShareDialog })),
);

interface FolderNodeViewProps {
  folder: FolderRow;
  level: number;
  hasChildren?: boolean;
  /** The top of a lost tree: where its removal from this device is offered. */
  lostTop?: boolean;
  isSelected?: boolean;
  onSelect?: (access: FolderAccess) => void;
  onToggleExpand: () => void;
  onRename?: (newName: string) => void;
  onDelete?: () => void;
  onArchive?: () => void;
  autoStartEditing?: boolean;
  onAutoEditStarted?: () => void;
  children?: React.ReactNode;
  hideArchiveAction?: boolean;
}

/**
 * FolderNodeView — renders one row of the folder tree.
 *
 * Rename/archive/delete/Share and drag-and-drop reparenting are wired to the rowboat graph via
 * `TreeView`'s `useCheckListHierarchy` handlers and `ShareDialog` (keyed by
 * `folder.owner_group_id`). Still dropped vs. the pre-port version: item count, Duplicate, and
 * the autocomplete-domain submenu — those are items-tree features with their own follow-up;
 * per-folder Import/Export are not here either —
 * export/import now live on `TreeViewHeader` (template-scoped, not per-row).
 */
export const FolderNodeView = memo(function FolderNodeView({
  folder,
  level,
  hasChildren = false,
  lostTop = false,
  isSelected = false,
  onSelect,
  onToggleExpand,
  onRename,
  onDelete,
  onArchive,
  autoStartEditing = false,
  onAutoEditStarted,
  children,
  hideArchiveAction = false,
}: FolderNodeViewProps) {
  const isTemplate = isTemplateFolder(folder);
  const isOrganizational = !isTemplate;

  const name = folder.name;
  const folderId = folder.id;
  const access = useFolderAccess(folderId);
  const parentAccess = useParentAccess();
  const { canDropOn } = useContext(DragRulesContext);
  // The row's expanded flag is shared, so someone who can't write it opens a folder on this device only.
  const [openHere, setOpenHere] = useState(folder.expanded);
  const expanded = access.write ? folder.expanded : openHere;
  const toggleExpand = access.write ? onToggleExpand : () => setOpenHere((open) => !open);
  const canMove = access.write && (parentAccess === null ? access.owner : parentAccess.write);
  const canRemove = canRemoveFolder(access, parentAccess);
  // An archived folder's Delete removes it for good, contents first.
  const showDelete = !folder.archived || canRemove;

  const [isEditing, setIsEditing] = useState(false);
  const [editedName, setEditedName] = useState(name);
  const [showShareDialog, setShowShareDialog] = useState(false);
  const { showConfirm } = useDialog();

  // Auto-start editing when requested (e.g., right after creation)
  useEffect(() => {
    if (autoStartEditing && !isEditing) {
      setEditedName(name);
      setIsEditing(true);
      onAutoEditStarted?.();
    }
  }, [autoStartEditing, isEditing, name, onAutoEditStarted]);

  const {
    attributes: dragAttributes,
    listeners: dragListeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: folderId,
    data: { folderId, folder },
    disabled: !canMove,
  });

  // A refused target stays enabled, so a drop over it does nothing and not land on the nearest other folder.
  const refused = !access.write || !canDropOn(folderId);

  // Droppable setup - ONLY organizational folders can accept drops
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `drop-${folderId}`,
    data: { isFolder: isOrganizational, folderId, refused },
    disabled: !isOrganizational,
  });

  const handleStartEdit = () => {
    setEditedName(name);
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
    if (editedName.trim() && editedName !== name && onRename) {
      onRename(editedName.trim());
    }
    setIsEditing(false);
  };

  const handleCancelEdit = () => {
    setEditedName(name);
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveEdit();
    } else if (e.key === 'Escape') {
      handleCancelEdit();
    }
  };

  const handleToggleArchived = async () => {
    if (folder.archived) {
      onArchive?.();
      return;
    }
    if (onArchive) {
      const confirmed = await showConfirm({
        title: 'Archive Item',
        message: name,
        confirmText: 'Archive',
        variant: 'danger',
      });
      if (confirmed) onArchive();
    }
  };

  const handleDelete = async () => {
    if (!folder.archived) {
      if (onArchive) {
        const confirmed = await showConfirm({
          title: 'Delete Item',
          message: name,
          confirmText: 'Delete',
          variant: 'danger',
        });
        if (confirmed) onArchive();
      }
      return;
    }
    if (onDelete && canRemove) {
      const confirmed = await showConfirm({
        title: 'Permanent Delete',
        message: name,
        confirmText: 'Delete Permanently',
        variant: 'danger',
      });
      if (confirmed) onDelete();
    }
  };

  const handleClick = () => {
    if (!isEditing && onSelect) {
      onSelect(access);
    }
  };

  return (
    <div>
      <div
        ref={setDropRef}
        className={`transition-all ${isDragging ? 'opacity-50' : ''} ${
          isOver && isOrganizational && !refused
            ? 'bg-green-100 dark:bg-green-900/30 border-2 border-green-500 border-dashed rounded'
            : ''
        }`}
      >
        <IndentedRow
          level={level}
          expanded={expanded}
          onToggleExpand={toggleExpand}
          hasChildren={hasChildren}
          className="group"
        >
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div
              ref={setDragRef}
              {...dragAttributes}
              {...dragListeners}
              className="cursor-grab active:cursor-grabbing flex-1 min-w-0"
            >
              <button
                type="button"
                onClick={handleClick}
                className={`flex items-center gap-2 rounded px-2 py-1 -mx-2 w-full min-w-0 transition-colors ${
                  isSelected
                    ? 'bg-green-100 dark:bg-green-900/30 hover:bg-green-150 dark:hover:bg-green-900/40'
                    : 'hover:bg-interactive-hover'
                }`}
              >
                {isTemplate ? (
                  <ListIcon className="h-4 w-4 shrink-0" size={16} />
                ) : (
                  <Folder className="h-4 w-4 shrink-0 text-yellow-600" />
                )}

                {isEditing ? (
                  <input
                    type="text"
                    value={editedName}
                    onChange={(e) => setEditedName(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onBlur={handleSaveEdit}
                    onClick={(e) => e.stopPropagation()}
                    className="flex-1 min-w-0 rounded border border-green-500 px-2 py-0.5 text-base bg-surface-elevated focus:outline-none focus:ring-2 focus:ring-green-500/20"
                  />
                ) : (
                  <span
                    className={`flex-1 min-w-0 truncate text-left text-base ${isTemplate ? 'font-semibold text-green-700 dark:text-green-400' : 'font-medium text-content-primary'}`}
                  >
                    {name}
                  </span>
                )}
              </button>
            </div>

            {folder.archived && !isEditing && (
              <Archive className="h-4 w-4 shrink-0 text-content-disabled" />
            )}

            {!isEditing && access.write && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    onClick={(e) => e.stopPropagation()}
                    className="shrink-0 rounded p-1 hover:bg-interactive-hover"
                    aria-label="More options"
                  >
                    <MoreVertical className="h-4 w-4 text-content-secondary" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={handleStartEdit}>
                    <Pencil className="mr-2 h-4 w-4" />
                    Rename
                  </DropdownMenuItem>
                  {access.share && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setShowShareDialog(true)}>
                        <Share2 className="mr-2 h-4 w-4" />
                        Share
                      </DropdownMenuItem>
                    </>
                  )}
                  {/* TODO: Duplicate/Autocomplete — items-tree features not
                      ported to rowboat yet; Import/Export now live on the tree row itself
                      (template-level) via TreeViewHeader, not this per-folder menu. */}
                  {!hideArchiveAction && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={handleToggleArchived}>
                        {folder.archived ? (
                          <>
                            <ArchiveX className="mr-2 h-4 w-4" />
                            Restore
                          </>
                        ) : (
                          <>
                            <Archive className="mr-2 h-4 w-4" />
                            Archive
                          </>
                        )}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  {showDelete && (
                    <DropdownMenuItem onClick={handleDelete} className="text-red-600">
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </IndentedRow>
      </div>

      {lostTop && <LostFolderNotice folder={folder} />}

      {expanded && (
        <FolderAccessContext.Provider value={access}>{children}</FolderAccessContext.Provider>
      )}

      {access.share && showShareDialog && (
        <Suspense fallback={null}>
          <ShareDialog open={showShareDialog} onOpenChange={setShowShareDialog} folder={folder} />
        </Suspense>
      )}
    </div>
  );
});
