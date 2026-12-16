import type { LucideIcon } from 'lucide-react';
import { ArrowDownAZ, ArrowDownZA, ListOrdered, Pencil, Plus } from 'lucide-react';
import type { SortMode } from '@/lib/sortPreference';

interface SessionHeaderProps {
  templateName: string;
  sessionName?: string;
  showAddForm: boolean;
  onToggleAddForm: (show: boolean) => void;
  onClearOrNew: () => void;
  onCycleViewMode: () => void;
  getViewModeLabel: () => string;
  getViewModeIcon: () => LucideIcon;
  sortMode: SortMode;
  onToggleSortMode: () => void;
  onBack: () => void;
  completedIn?: string;
  readOnly: boolean;
}

/**
 * Header component for the session view.
 * Contains template name, view mode toggle, add/edit button, and navigation.
 */
export function SessionHeader({
  templateName,
  sessionName,
  showAddForm,
  onToggleAddForm,
  onClearOrNew,
  onCycleViewMode,
  getViewModeLabel,
  getViewModeIcon,
  sortMode,
  onToggleSortMode,
  onBack,
  completedIn,
  readOnly,
}: SessionHeaderProps) {
  return (
    <div className="border-b border-divider-primary p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold text-content-primary sm:text-xl lg:text-2xl truncate">
            {sessionName ? `${templateName} · ${sessionName}` : templateName}
          </h1>
          {readOnly && (
            <p className="text-sm text-content-secondary">
              Read-only: you can see this list but not change it.
            </p>
          )}
          {completedIn && (
            <p className="text-sm text-content-secondary">{`Completed in ${completedIn}`}</p>
          )}
        </div>
        {showAddForm ? (
          <button
            type="button"
            onClick={() => onToggleAddForm(false)}
            className="rounded bg-green-600 px-4 py-2 text-base text-white hover:bg-green-700 min-h-[44px] shrink-0"
          >
            Done
          </button>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            {!readOnly && (
              <button
                type="button"
                onClick={onClearOrNew}
                className="rounded border border-divider-primary bg-surface-elevated px-4 py-2 text-base font-medium text-content-primary hover:bg-interactive-hover min-h-[44px]"
              >
                New
              </button>
            )}
            {!readOnly && (
              <button
                type="button"
                onClick={onCycleViewMode}
                className="flex items-center justify-center rounded bg-surface-tertiary p-3 text-content-primary hover:bg-interactive-hover min-h-[44px] min-w-[44px]"
                aria-label={`Switch to ${getViewModeLabel()} view`}
              >
                {(() => {
                  const Icon = getViewModeIcon();
                  return <Icon className="h-5 w-5" />;
                })()}
              </button>
            )}
            {/* Sort Mode Toggle: manual -> A-Z -> Z-A */}
            <button
              type="button"
              onClick={onToggleSortMode}
              className="flex items-center justify-center rounded bg-surface-tertiary p-3 text-content-primary hover:bg-interactive-hover min-h-[44px] min-w-[44px]"
              aria-label={
                sortMode === 'manual'
                  ? 'Switch to A-Z order'
                  : sortMode === 'ascending'
                    ? 'Switch to Z-A order'
                    : 'Switch to manual order'
              }
              title={
                sortMode === 'manual'
                  ? 'Manual order'
                  : sortMode === 'ascending'
                    ? 'Sorted A-Z'
                    : 'Sorted Z-A'
              }
            >
              {sortMode === 'ascending' ? (
                <ArrowDownAZ className="h-5 w-5" />
              ) : sortMode === 'descending' ? (
                <ArrowDownZA className="h-5 w-5" />
              ) : (
                <ListOrdered className="h-5 w-5" />
              )}
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={() => onToggleAddForm(true)}
                className="flex items-center gap-1.5 rounded bg-green-600 px-4 py-2 text-base text-white hover:bg-green-700 min-h-[44px]"
                aria-label="Add and edit items"
              >
                <Plus className="h-5 w-5" />
                <Pencil className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className="rounded bg-green-600 px-4 py-2 text-base text-white hover:bg-green-700 min-h-[44px]"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
