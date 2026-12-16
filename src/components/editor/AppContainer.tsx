import { lazy, Suspense, useEffect, useState } from 'react';
import { UpgradeBanner } from '@/components/billing';
import { TreeView } from '@/components/tree';
import { LoadingScreen } from '@/components/ui/loading';
import { ItemLimitExceededError, useCheckListHierarchy, useFolder, useOwnListCount } from '@/hooks';
import { useSessionCleanup } from '@/hooks/useSessionCleanup';
import type { FolderAccess } from '@/lib/folderAccess';
import { useDialogManager } from '@/lib/useDialogManager';
import { useNavigationHistory } from '@/lib/useNavigationHistory';
import { useTemplateNavigation } from '@/lib/useTemplateNavigation';
import { usePort, useRowboat } from '@/rowboat';
import * as sessionService from '@/services/sessionService';
import * as subscriptionService from '@/services/subscriptionService';
import { DialogManager, type SessionExportData } from './DialogManager';

// Lazy load heavy components to reduce initial bundle
const SessionView = lazy(() =>
  import('@/components/session/SessionView').then((m) => ({ default: m.SessionView })),
);

const ReadOnlyListView = lazy(() =>
  import('@/components/session/ReadOnlyListView').then((m) => ({ default: m.ReadOnlyListView })),
);

interface AppContainerProps {
  onSignOut?: () => void;
  onSignIn?: () => void;
  onDeleteAccount?: () => void;
  isAuthenticated: boolean;
}

/**
 * AppContainer — renders the folder tree (or a session view) over the rowboat graph.
 *
 * Template/session selection, the subscription/upgrade banner, and export/import dialogs are
 * wired onto the rowboat graph (`g` via `useRowboat()`) and the services (`sessionService`,
 * `subscriptionService`, `useCheckListHierarchy`).
 *
 * The top-level view (tree vs session) is driven by `useNavigationHistory`'s `navState`, so browser
 * back/forward toggle TreeView↔SessionView. Opening a session pushes a history entry; switching
 * sessions replaces it. This is nav-only: on mount the hash is reset to `main`, so a reload or a
 * pasted `#session/…` URL lands on the tree (no deep-link/id-resolution restore).
 */
export function AppContainer({
  onSignOut,
  onSignIn,
  onDeleteAccount,
  isAuthenticated,
}: AppContainerProps) {
  const { author } = usePort();
  const g = useRowboat();
  const { dialogs, openDialog, setDialogOpen } = useDialogManager();
  const { selectedTemplateId, selectedFolderId, selectTemplate, selectFolder, clearSelection } =
    useTemplateNavigation();
  const { navState, navigateTo, goBack, replaceState } = useNavigationHistory();

  // Nav-only: reset the hash to `main` on mount so a reload / pasted `#session/…` lands on the tree.
  useEffect(() => {
    replaceState({ view: 'main' });
  }, [replaceState]);

  const { addFolder, getAllTemplateFolders } = useCheckListHierarchy({
    createdBy: author ?? 'anon',
  });

  const listCount = useOwnListCount();
  useSessionCleanup();

  const [upgradeReason, setUpgradeReason] = useState<string | undefined>(undefined);
  const [sessionExportData, setSessionExportData] = useState<SessionExportData | null>(null);

  const selectedFolder = useFolder(selectedFolderId ?? null) ?? null;
  const sessionTemplate = useFolder(navState.view === 'session' ? navState.templateId : null);
  const importParentFolder =
    selectedFolder && selectedFolder.type === 'folder' ? selectedFolder : undefined;

  const handleAddFolder = async (name: string, isTemplate: boolean) => {
    try {
      if (isTemplate) {
        if (listCount === null)
          throw new Error('A list was added before the folder tree was ready');
        if (!subscriptionService.canCreateList(g, listCount)) {
          throw new ItemLimitExceededError(subscriptionService.getMaxLists(g));
        }
      }
      await addFolder(name, selectedFolderId ?? null, isTemplate ? 'template-folder' : 'folder');
    } catch (error) {
      if (error instanceof ItemLimitExceededError) {
        setUpgradeReason(`${error.maxItems} list limit reached`);
        openDialog('showUpgrade');
      } else {
        throw error;
      }
    }
  };

  const handleAddTemplateClick = () => {
    if (listCount === null) throw new Error('A list was added before the folder tree was ready');
    if (subscriptionService.isAtListLimit(g, listCount)) {
      setUpgradeReason(`${subscriptionService.getMaxLists(g)} list limit reached`);
      openDialog('showUpgrade');
    } else {
      openDialog('showAddTemplate');
    }
  };

  const handleHeaderClick = () => {
    clearSelection();
  };

  const handleBackToTemplates = () => {
    goBack();
    clearSelection();
  };

  const handleSwitchSession = (newSessionId: string) => {
    // A session switch replaces the current history entry — it isn't a new back-stop.
    if (navState.view === 'session') {
      replaceState({ view: 'session', templateId: navState.templateId, sessionId: newSessionId });
    }
  };

  const handleTemplateSelect = async (templateId: string, access: FolderAccess) => {
    const sessions = sessionService.getSessions(g, templateId).filter((s) => !s.archived);

    let sessionId: string | null;
    if (sessions.length > 0) {
      const latest = sessions.reduce((latest, current) =>
        current.createdAt > latest.createdAt ? current : latest,
      );
      sessionId = latest.id;
    } else {
      sessionId = access.write ? await sessionService.createSession(g, templateId) : null;
    }

    selectTemplate(templateId);
    navigateTo({ view: 'session', templateId, sessionId });
  };

  const handleExportSession = (templateId: string, sessionId: string) => {
    setSessionExportData({ templateId, sessionId });
    openDialog('showSessionExport');
  };

  // If viewing a shopping session, show SessionView — driven by navState so browser
  // back/forward toggle the tree↔session view.
  if (navState.view === 'session') {
    if (sessionTemplate) {
      if (navState.sessionId === null) {
        return (
          <Suspense fallback={<LoadingScreen />}>
            <ReadOnlyListView template={sessionTemplate} onBack={handleBackToTemplates} />
          </Suspense>
        );
      }
      return (
        <Suspense fallback={<LoadingScreen />}>
          <SessionView
            template={sessionTemplate}
            sessionId={navState.sessionId}
            onBack={handleBackToTemplates}
            onSwitchSession={handleSwitchSession}
            navState={navState}
            navigateTo={navigateTo}
            goBack={goBack}
          />
        </Suspense>
      );
    }
  }

  return (
    <div className="h-screen bg-neutral-50 dark:bg-neutral-900 flex flex-col">
      <main
        id="main-content"
        className="mx-auto max-w-full sm:max-w-3xl lg:max-w-4xl w-full flex-1 flex flex-col min-h-0 p-3 sm:p-4 lg:p-6"
      >
        <UpgradeBanner onUpgradeClick={() => openDialog('showUpgrade')} />

        <TreeView
          selectedTemplateId={selectedTemplateId}
          selectedFolderId={selectedFolderId}
          selectionHandlers={{
            onFolderSelect: selectFolder,
            onTemplateSelect: (templateId, access) => {
              void handleTemplateSelect(templateId, access);
            },
            onOpenSession: (templateId, sessionId) => {
              selectTemplate(templateId);
              navigateTo({ view: 'session', templateId, sessionId });
            },
            onExportSession: handleExportSession,
          }}
          headerActions={{
            onHeaderClick: handleHeaderClick,
            onAddFolder: () => openDialog('showAddFolder'),
            onAddTemplate: handleAddTemplateClick,
            onExport: () => openDialog('showExport'),
            onImport: () => openDialog('showImport'),
          }}
          authProps={{
            onSignOut,
            onSignIn,
            onDeleteAccount,
            isAuthenticated,
            showProfileDialog: dialogs.showProfile,
            onShowProfileDialogChange: (show) => setDialogOpen('showProfile', show),
          }}
          subscriptionInfo={{
            subscriptionTier: subscriptionService.getTierDisplayName(
              subscriptionService.getSubscriptionTier(g),
            ),
            listCount: listCount ?? undefined,
            maxLists: subscriptionService.getMaxLists(g),
            onUpgradeClick: () => openDialog('showUpgrade'),
          }}
        />

        <DialogManager
          dialogs={dialogs}
          setDialogOpen={setDialogOpen}
          importParentFolder={importParentFolder}
          onAddFolder={handleAddFolder}
          upgradeReason={upgradeReason}
          onUpgradeDialogClose={() => setUpgradeReason(undefined)}
          sessionExportData={sessionExportData}
          listCount={listCount}
          templates={getAllTemplateFolders()}
          authCallbacks={{
            onSignOut,
            onDeleteAccount,
          }}
        />
      </main>
    </div>
  );
}
