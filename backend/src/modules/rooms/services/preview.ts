import type { PreviewState } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';
import { AppError } from '../../../platform/appError.ts';
import { isHost, isOpen } from '../policies/policy.ts';
import type { RoomRow } from '../repositories/repository.ts';
import { createEntry, roomClosedError } from './entry.ts';
import type { RoomDeps } from './view.ts';

function previewState(room: RoomRow) {
  return {
    enabled: room.preview_enabled ?? true,
    revision: room.preview_revision ?? 0,
    pending: false,
    hostUserId: room.host_user_id,
    isPublic: room.visibility === 'public',
  };
}

export function createPreviewControl(deps: Pick<RoomDeps, 'repo' | 'hasPass' | 'identity' | 'sessions' | 'groups'>) {
  const { repo } = deps;
  const { silentAccess } = createEntry(deps);

  async function inspect<T>(roomId: string, work: (state: ReturnType<typeof previewState>, tx: Database) => Promise<T>) {
    return repo.transaction(async (client, tx) => {
      const room = (await client.lockForEntry(roomId)).rows[0];
      if (!isOpen(room)) throw roomClosedError();
      return work(previewState(room), tx);
    });
  }

  async function set(roomId: string, userId: string, enabled: boolean, replay?: PreviewState) {
    return repo.transaction(async client => {
      const room = (await client.lockForEntry(roomId)).rows[0];
      if (!isOpen(room)) throw roomClosedError();
      if (!isHost(room, userId)) throw new AppError('NOT_HOST');
      if (replay && replay.revision !== room.preview_revision)
        throw new AppError('INVALID_STATE', 'Preview has changed.', 409);
      const result = enabled === room.preview_enabled ? room : (await client.setPreview(roomId, enabled)).rows[0];
      const { revision, pending } = previewState(result);
      return { enabled, revision, pending };
    });
  }

  return { inspect, set, silentAccess };
}
