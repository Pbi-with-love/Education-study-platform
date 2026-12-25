import type { DomainEvent, EventHandlers } from '../../../platform/events.ts';
import type { Database } from '../../../platform/db.ts';
import type { Discussion } from '../../discussion/index.ts';
import type { Sessions } from '../../sessions/index.ts';
import type { NotificationPorts, NotificationService } from './service.ts';

export type HandlerPorts = Pick<NotificationPorts, 'rooms' | 'groups'> & {
  discussion: Pick<Discussion, 'messageSender' | 'asker' | 'askedNote' | 'boardAnswerAuthor'>;
  sessions: Pick<Sessions, 'visible'>;
};
// A dropped session that starts again does not call the group again.
const QUIET_MINUTES = 60;
type Payload = { messageId: string; questionId: string; groupId: string; noteId: string; boardQuestionId: string; answerId: string; postId?: string; version?: number };
const payload = (event: DomainEvent) => event.payload as Payload;

export function createHandlers(service: NotificationService, { rooms, groups, discussion, sessions }: HandlerPorts) {
  /** Whether the person is still in the room; someone who only left it is. */
  const seesRoom = async (userId: string, roomId: string, tx: Database) =>
    (await rooms.placesFor(userId, [roomId], tx)).has(roomId);
  return {
    async 'board.answered'(event: DomainEvent, tx: Database) {
      const { boardQuestionId, answerId } = payload(event);
      const actorId = await discussion.boardAnswerAuthor(answerId,tx);
      if (!actorId || !event.userId || actorId===event.userId) return;
      await service.create(tx,[event.userId],{ type:'board_question_answered', actorId, boardQuestionId,
        sourceKey:'board:'+answerId });
    },
    async 'message.mentioned'(event: DomainEvent, tx: Database) {
      const { messageId } = payload(event);
      const userId = event.userId;
      const message = await discussion.messageSender(messageId, tx);
      if (!userId || !message) return;
      // The mention was saved without a lock against a ban or a removal, so ask again.
      const sees = event.roomId ? await seesRoom(userId, event.roomId, tx)
        : !!(await groups.placesFor(userId, [message.groupId!], tx)).get(message.groupId!)?.isMember;
      if (!sees) return;
      await service.create(tx, [userId], { type: 'mention', actorId: message.senderId, roomId: event.roomId,
        groupId: event.roomId ? null : message.groupId, messageId, sourceKey: 'mention:' + messageId });
    },
    // Goes to the asker and to nobody else; nothing here may tell anyone who that is.
    async 'question.answered'(event: DomainEvent, tx: Database) {
      const { messageId, questionId } = payload(event);
      const message = await discussion.messageSender(messageId, tx);
      if (!event.userId || !message || !await seesRoom(event.userId, event.roomId!, tx)) return;
      await service.create(tx, [event.userId], { type: 'question_answered', actorId: message.senderId,
        roomId: event.roomId, messageId, questionId, sourceKey: 'answered:' + messageId });
    },
    // Never an actor: it would name the asker.
    async 'answer.accepted'(event: DomainEvent, tx: Database) {
      const { messageId, questionId } = payload(event);
      if (!event.userId || event.userId === await discussion.asker(questionId, tx)) return;
      if (!await seesRoom(event.userId, event.roomId!, tx)) return;
      await service.create(tx, [event.userId], { type: 'answer_accepted', roomId: event.roomId, messageId,
        questionId, sourceKey: 'accepted:' + messageId });
    },
    async 'session.started'(event: DomainEvent, tx: Database) {
      const roomId = event.roomId!;
      const groupId = await rooms.groupIdOf(roomId, tx);
      if (!groupId) return;
      const inside = new Set(sessions.visible(roomId).map(tab => tab.userId));
      const members = (await groups.members(groupId, tx)).map(member => member.userId)
        .filter(id => id !== event.userId && !inside.has(id));
      const banned = await rooms.bannedAmong(roomId, members, tx);
      const userIds = members.filter(id => !banned.has(id));
      await service.create(tx, userIds, { type: 'group_session_started', actorId: event.userId, roomId, groupId,
        sourceKey: 'session:' + event.sessionId }, QUIET_MINUTES);
    },
    // Once per note, and per post and version, also when the request was taken back and made again.
    async 'note.public_asked'(event: DomainEvent, tx: Database) {
      const { noteId, postId, version } = payload(event);
      const note = await discussion.askedNote(noteId, tx);
      if (!note || note.contributorId !== event.userId) return;
      await service.create(tx, [note.contributorId], { type: 'note_public_asked', actorId: note.pinnerId, noteId,
        sourceKey: 'note:' + noteId + (postId ? ':' + postId + ':' + version : '') });
    },
    async 'group.invited'(event: DomainEvent & { id?: string }, tx: Database) {
      const { groupId } = payload(event);
      if (!event.userId) return;
      // Undefined: the invitation is already gone.
      const actorId = await groups.inviter(groupId, event.userId, tx);
      if (actorId === undefined) return;
      await service.create(tx, [event.userId], { type: 'group_invited', actorId, groupId,
        sourceKey: 'invited:' + groupId + ':' + event.id });
    },
  } satisfies EventHandlers;
}
