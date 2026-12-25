import type { GroupMessageInput } from '@nexus/contracts';
import { describeError, type Logger } from '../../../platform/logger.ts';
import type { createEmitToUsers } from '../../../platform/socket.ts';
import type { Groups } from '../../groups/index.ts';
import type { DiscussionService } from './service.ts';

export function groupChat(service: DiscussionService, groups: Groups, emit: ReturnType<typeof createEmitToUsers>,
  logger?: Logger) {
  // Runs after the commit: a failure here must not turn a stored change into an error answer.
  async function toMembers(groupId: string, event: string, send: (userIds: string[]) => void) {
    try {
      send((await groups.members(groupId)).map(m => m.userId));
    } catch (error) {
      logger?.error({ event, err: describeError(error) }, '[group chat]');
    }
  }
  const deleted = (groupId: string, messageId: string) => toMembers(groupId, 'group:message:deleted',
    ids => emit(ids, 'group:message:deleted', {groupId,messageId}));
  return {
    deleted,
    history: service.groupHistory,
    async send(groupId: string, userId: string, input: GroupMessageInput) {
      const result = await service.sendGroup(groupId,userId,input);
      if (result.isNew) await toMembers(groupId,'group:message',ids => emit(ids,'group:message',
        {groupId,message:result.message,clientMessageId:input.clientMessageId}));
      return result;
    },
    async remove(groupId: string, userId: string, messageId: string) {
      if (await service.deleteGroupMessage(groupId,userId,messageId)) await deleted(groupId,messageId);
    },
  };
}
