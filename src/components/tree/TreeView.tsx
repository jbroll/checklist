import { closestCenter, DndContext, DragOverlay } from '@dnd-kit/core';
import { useCallback, useMemo, useState } from 'react';
import { InstallInstructionsDialog } from '@/components/ui/InstallInstructionsDialog';
import { isTemplateFolder, useCheckListHierarchy } from '@/hooks';
import { useFolderAccess } from '@/hooks/useFolderAccess';
import { usePWAInstall } from '@/lib/usePWAInstall';
import { useFolderTree, usePort, useSyncStatus } from '@/rowboat';
import { FolderNodeView } from './FolderNodeView';
import { FolderNotices } from './FolderNotices';
import { ReorderDropZone } from './ReorderDropZone';
import { SessionRowView } from './SessionRowView';
import { TreeViewHeader } from './TreeViewHeader';
import { DragRulesContext } from './treeAccess';
import { canDropOn, toTreeNodes, treeKeys } from './treeNodes';
import type {
  TreeNode,
  TreeViewArchiveSettings,
  TreeViewAuthProps,
  TreeViewHeaderActions,
  TreeViewSelectionHandlers,
  TreeViewSubscriptionInfo,
} from './treeTypes';
import { useTreeActions } from './useTreeActions';
import { useTreeDragDrop } from './useTreeDragDrop';

const idsIn = (tops: { id: string; children: unknown[] }[]): Set<string> =>
  new Set(tops.flatMap((top) => [top.id, ...idsIn(top.children as typeof tops)]));

interface TreeViewProps {
  selectedTemplateId?: string | null;
  selectedFolderId?: string | null;
  selectionHandlers?: TreeViewSelectionHandlers;
  headerActions?: TreeViewHeaderActions;
  authProps?: TreeViewAuthProps;
  archiveSettings?: TreeViewArchiveSettings;
  subscriptionInfo?: TreeViewSubscriptionInfo;
}

export function TreeView({
  selectedTemplateId,
  selectedFolderId,
  selectionHandlers = {},
  headerActions = {},
  authProps = {},
  archiveSettings = {},
  subscriptionInfo = {},
}: TreeViewProps) {
  const { onFolderSelect, onTemplateSelect, onOpenSession, onExportSession } = selectionHandlers;
  const { onHeaderClick, onAddFolder, onAddTemplate, onExport, onImport } = headerActions;
  const { subscriptionTier, listCount, maxLists, onUpgradeClick } = subscriptionInfo;
  const {
    onSignOut,
    onSignIn,
    onDeleteAccount,
    isAuthenticated,
    showProfileDialog,
    onShowProfileDialogChange,
  } = authProps;
  const {
    hideArchivedTemplatesToggle = false,
    hideArchivedSessionsToggle = false,
    hideArchiveAction = false,
  } = archiveSettings;
  const [showArchivedSessions, setShowArchivedSessions] = useState(false);

  const { author } = usePort();
  const { findById, renameNode, archiveNode, unarchiveNode, deleteNode, moveNode } =
    useCheckListHierarchy({ createdBy: author ?? 'anon' });

  const { mine, shared, ready } = useFolderTree('folder');
  const offline = useSyncStatus().lastError === 'offline';

  const ownIds = useMemo(() => idsIn(mine), [mine]);
  const keys = useMemo(() => treeKeys(mine, shared), [mine, shared]);
  const selectedAccess = useFolderAccess(selectedFolderId ?? null);

  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [showArchivedTemplates, setShowArchivedTemplates] = useState(false);

  // PWA install state
  const { showInstallOption, hasNativePrompt, triggerInstall } = usePWAInstall();
  const [showInstallDialog, setShowInstallDialog] = useState(false);

  const handleInstallApp = useCallback(() => {
    if (hasNativePrompt) {
      triggerInstall();
    } else {
      setShowInstallDialog(true);
    }
  }, [hasNativePrompt, triggerInstall]);

  const {
    activeFolderId,
    sensors,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDragCancel,
  } = useTreeDragDrop({ findById, isOwn: (id) => ownIds.has(id), moveNode });

  const draggedFolder = activeFolderId === null ? undefined : findById(activeFolderId);
  const dragRules = useMemo(
    () => ({
      canDropOn: (destId: string | null) =>
        activeFolderId === null || canDropOn(keys, activeFolderId, destId),
    }),
    [keys, activeFolderId],
  );

  const {
    handleToggleFolderExpand,
    handleRenameFolder,
    handleToggleArchiveFolder,
    handleDeleteFolder,
    handleToggleArchiveSession,
    handleRenameSession,
    handleDeleteSession,
  } = useTreeActions({ renameNode, archiveNode, unarchiveNode, deleteNode });

  const folderTree = useMemo(
    () => toTreeNodes(mine, showArchivedTemplates),
    [mine, showArchivedTemplates],
  );
  const sharedTree = useMemo(
    () => toTreeNodes(shared, showArchivedTemplates),
    [shared, showArchivedTemplates],
  );

  const renderNode = (node: TreeNode, underLost = false): React.ReactNode => {
    const { folder, children } = node;
    const isTemplate = isTemplateFolder(folder);

    let sessionChildren: React.ReactNode[] = [];
    if (isTemplate) {
      const activeSessions = folder.sessions
        .filter((s) => showArchivedSessions || !s.archived)
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt);

      sessionChildren = activeSessions.map((session) => (
        <SessionRowView
          key={session.id}
          session={session}
          templateName={folder.name}
          items={folder.items}
          level={node.level + 1}
          onOpen={(sessionId) => onOpenSession?.(folder.id, sessionId)}
          onArchive={(sessionId) =>
            handleToggleArchiveSession(folder.id, sessionId, session.archived)
          }
          onDelete={(sessionId) => handleDeleteSession(folder.id, sessionId)}
          onExport={
            node.archivedInTree ? undefined : (sessionId) => onExportSession?.(folder.id, sessionId)
          }
          onRename={(sessionId, name) => handleRenameSession(folder.id, sessionId, name)}
          allSessions={activeSessions}
          hideArchiveAction={hideArchiveAction}
        />
      ));
    }

    const hasChildren = children.length > 0 || sessionChildren.length > 0;

    return (
      <FolderNodeView
        key={folder.id}
        folder={folder}
        level={node.level}
        hasChildren={hasChildren}
        lostTop={node.lost && !underLost}
        isSelected={selectedFolderId === folder.id || selectedTemplateId === folder.id}
        onSelect={(access) => {
          onFolderSelect?.(folder.id);
          if (isTemplate) onTemplateSelect?.(folder.id, access);
        }}
        onToggleExpand={() => handleToggleFolderExpand(folder)}
        onRename={(newName) => handleRenameFolder(folder, newName)}
        onArchive={() => handleToggleArchiveFolder(folder)}
        onDelete={() => handleDeleteFolder(folder)}
        autoStartEditing={editingFolderId === folder.id}
        onAutoEditStarted={() => setEditingFolderId(null)}
        hideArchiveAction={hideArchiveAction}
      >
        {sessionChildren}
        {children.map((childNode, childIndex) => (
          <div key={childNode.folder.id}>
            {childIndex === 0 && (
              <ReorderDropZone
                id={`reorder-before-${childNode.folder.id}`}
                beforeItemId={childNode.folder.id}
                parentId={folder.id}
                isDragging={!!activeFolderId}
                keepSpace
              />
            )}
            {renderNode(childNode, node.lost || underLost)}
            <ReorderDropZone
              id={`reorder-after-${childNode.folder.id}`}
              afterItemId={childNode.folder.id}
              beforeItemId={children[childIndex + 1]?.folder.id}
              parentId={folder.id}
              isDragging={!!activeFolderId}
              keepSpace
            />
          </div>
        ))}
      </FolderNodeView>
    );
  };

  return (
    <DragRulesContext.Provider value={dragRules}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div className="rounded-lg border border-divider-primary bg-surface-elevated flex flex-col flex-1 min-h-0">
          <TreeViewHeader
            isDragging={!!activeFolderId}
            canCreateFolderOrList={ready && selectedAccess.write}
            canImport={ready && selectedAccess.write}
            showArchivedTemplates={showArchivedTemplates}
            showArchivedSessions={showArchivedSessions}
            hideArchivedTemplatesToggle={hideArchivedTemplatesToggle}
            hideArchivedSessionsToggle={hideArchivedSessionsToggle}
            onHeaderClick={onHeaderClick || (() => {})}
            onAddFolder={onAddFolder || (() => {})}
            onAddTemplate={onAddTemplate || (() => {})}
            onExport={onExport || (() => {})}
            onImport={onImport || (() => {})}
            onToggleShowArchivedTemplates={() => setShowArchivedTemplates((v) => !v)}
            onToggleShowArchivedSessions={() => setShowArchivedSessions((v) => !v)}
            onSignOut={onSignOut}
            onSignIn={onSignIn}
            onDeleteAccount={onDeleteAccount}
            isAuthenticated={isAuthenticated}
            showProfileDialog={showProfileDialog}
            onShowProfileDialogChange={onShowProfileDialogChange}
            canInstallApp={showInstallOption}
            onInstallApp={handleInstallApp}
            onAbout={() => {
              window.location.href = '/about.html';
            }}
            subscriptionTier={subscriptionTier}
            listCount={listCount}
            maxLists={maxLists}
            onUpgradeClick={onUpgradeClick}
          />

          {ready && <FolderNotices />}

          {!ready ? (
            <output className="block p-8 text-center text-content-tertiary">
              {offline ? 'Your lists load once this device is online.' : 'Loading…'}
            </output>
          ) : folderTree.length === 0 && sharedTree.length === 0 ? (
            <div className="p-8 text-center text-content-tertiary">
              <p>No lists yet.</p>
              <p className="mt-1 text-sm">Create a folder to organize your list items.</p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto min-h-0">
              <div className="divide-y divide-divider-secondary p-2">
                {folderTree.map((node, index) => (
                  <div key={node.folder.id}>
                    {index === 0 && (
                      <ReorderDropZone
                        id={`reorder-before-${node.folder.id}`}
                        beforeItemId={node.folder.id}
                        isDragging={!!activeFolderId}
                        keepSpace
                      />
                    )}
                    {renderNode(node)}
                    <ReorderDropZone
                      id={`reorder-after-${node.folder.id}`}
                      afterItemId={node.folder.id}
                      beforeItemId={folderTree[index + 1]?.folder.id}
                      isDragging={!!activeFolderId}
                      keepSpace
                    />
                  </div>
                ))}
                {sharedTree.length > 0 && (
                  <section aria-label="Shared with me" className="pt-2">
                    <h2 className="px-2 py-1 text-xs font-medium uppercase text-content-tertiary">
                      Shared with me
                    </h2>
                    {sharedTree.map((node) => renderNode(node))}
                  </section>
                )}
              </div>
            </div>
          )}
        </div>

        {/* The overlay stays over the rows for a moment after a drop and must not take their clicks. */}
        <DragOverlay style={{ pointerEvents: 'none' }}>
          {draggedFolder ? (
            <div className="bg-surface-elevated border-2 border-green-500 rounded-md px-3 py-2 shadow-lg opacity-90">
              <span className="font-medium">{draggedFolder.name}</span>
            </div>
          ) : null}
        </DragOverlay>

        <InstallInstructionsDialog open={showInstallDialog} onOpenChange={setShowInstallDialog} />
      </DndContext>
    </DragRulesContext.Provider>
  );
}
