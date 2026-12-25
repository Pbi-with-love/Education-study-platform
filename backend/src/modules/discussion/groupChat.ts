import type { GroupMessageInput } from '@nexus/contracts';
import type { createEmitToUsers } from '../../platform/socket.ts';
import type { Groups } from '../groups/index.ts';
import type { DiscussionService } from './service.ts';

export function groupChat(service: DiscussionService, groups: Groups, emit: ReturnType<typeof createEmitToUsers>) {
  const audience = async (groupId: string) => (await groups.members(groupId)).map(m => m.userId);
  async function deleted(groupId: string, messageId: string) {
    emit(await audience(groupId), 'group:message:deleted', {groupId,messageId});
  }
  return {
    deleted,
    history: service.groupHistory,
    async send(groupId: string, userId: string, input: GroupMessageInput) {
      const result = await service.sendGroup(groupId,userId,input);
      if (result.isNew) emit(await audience(groupId),'group:message',
        {groupId,message:result.message,clientMessageId:input.clientMessageId});
      return result;
    },
    async remove(groupId: string, userId: string, messageId: string) {
      if (await service.deleteGroupMessage(groupId,userId,messageId)) await deleted(groupId,messageId);
    },
  };
}
