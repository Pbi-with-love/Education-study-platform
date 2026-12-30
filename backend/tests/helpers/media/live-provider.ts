import type { MediaProvider, MediaTarget } from '../../../src/modules/media/index.ts';

// 085 owns publishing, so until then the synthetic publisher joins beside the backend and must not look like an intruder.
export const syntheticPublisher = 'publisher';

type Hook = (target: Pick<MediaTarget, 'room'> & Partial<MediaTarget>) => Promise<void> | void;

export const hooks: { beforePermissions?: Hook; afterPermissions?: Hook; beforeDelete?: Hook } = {};

// Every call reaches the real SFU. The hooks only choose the moment.
export function observedProvider(real: MediaProvider): MediaProvider {
  return {
    ...real,
    async listParticipants(room) {
      return (await real.listParticipants(room)).filter(({ identity }) => identity !== syntheticPublisher);
    },
    async setPermissions(target, permissions) {
      await hooks.beforePermissions?.(target);
      await real.setPermissions(target, permissions);
      await hooks.afterPermissions?.(target);
    },
    async deleteRoom(room) {
      await hooks.beforeDelete?.({ room });
      await real.deleteRoom(room);
    },
  };
}
