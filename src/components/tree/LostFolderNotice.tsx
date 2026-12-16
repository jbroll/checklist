import { itemsWithUnsentWork, unsentItems } from '@/lib/unsentText';
import { useForgetRows } from '@/rowboat';
import type { FolderRow } from '@/schema/folder';
import { DeleteFlow } from './DeleteFlow';

/** What a lost folder says and the one thing the person can do with it. */
export function LostFolderNotice({ folder }: { folder: FolderRow }) {
  const forget = useForgetRows();
  return (
    <div className="flex flex-wrap items-center gap-2 px-2 py-1 text-sm text-content-secondary">
      <span>No longer shared with you</span>
      <span>Last changed {new Date(folder.updated_at).toLocaleDateString()}</span>
      <DeleteFlow
        label="Remove from this device"
        name={`Remove ${folder.name} from this device`}
        firstCount={null}
        question={(n) =>
          `Remove ${folder.name} from this device? ${itemsWithUnsentWork(n)} will be deleted too.`
        }
        confirmName={(n) => `Delete ${unsentItems(n)} and remove ${folder.name}`}
        run={(agreed) => forget('folder', folder.id, { discardUnsent: agreed })}
      />
    </div>
  );
}
