import type { GroupMessageInput, Mention } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { Database } from '../../../platform/db.ts';
import { recordEvents } from '../../../platform/events.ts';
import type { Groups } from '../../groups/index.ts';
import type { Identity } from '../../identity/index.ts';
import { entryError, type Rooms } from '../../rooms/index.ts';
import type { QuestionService } from './questions.ts';
import { canChat, canDelete, senderOf } from '../policies/policy.ts';
import type { DiscussionRepository, Place } from '../repositories/repository.ts';

type Client = ReturnType<DiscussionRepository['within']>;
type Row = Awaited<ReturnType<Client['messages']>>['rows'][number];
type Sender = { roomId: string; sessionId: string; user: { id: string } };
type Input = { body: string; clientMessageId?: string; questionId?: string; mentionIds?: string[] };
const missing = () => new AppError('MESSAGE_NOT_FOUND', undefined, 404);
const pageSize = 50;

export function createMessages(repo: DiscussionRepository, identity: Pick<Identity,'publicProfiles'>,
  questions: QuestionService, rooms: Pick<Rooms,'mentionable'|'memberRoles'|'readAccess'>,
  groups: Pick<Groups,'requireMember'|'lock'>, allowChat: (id:string)=>boolean) {
  async function hydrate(rows: Row[], tx?: Database) {
    const links = (await (tx ? repo.within(tx) : repo).mentions(rows.map(row => row.id))).rows;
    const profiles = await identity.publicProfiles([
      ...rows.flatMap(row => row.sender_user_id ?? []), ...links.map(link => link.user_id),
    ], tx);
    const byMessage = new Map<string,Mention[]>();
    for (const {message_id, user_id} of links) {
      const profile = profiles.get(user_id);
      if (!profile) continue;
      const mentions = byMessage.get(message_id) ?? [];
      mentions.push({userId:user_id, username:profile.username});
      byMessage.set(message_id,mentions);
    }
    return rows.reverse().map(row => {
      const sender = senderOf(row.sender_user_id, row.sender_user_id ? profiles.get(row.sender_user_id) : undefined);
      return {
        id: row.id, body: row.body, questionId: row.question_id, messageType: row.message_type,
        createdAt: row.created_at, senderUserId: row.sender_user_id, senderName: sender.name,
        senderAvatarUrl: sender.avatarUrl, mentions: byMessage.get(row.id) ?? [],
      };
    });
  }
  type Message = Awaited<ReturnType<typeof hydrate>>[number];
  function groupMessage(groupId: string, m: Message) {
    return { groupId, id:m.id, body:m.body, createdAt:m.createdAt.toISOString(), senderUserId:m.senderUserId,
      senderName:m.senderName, senderAvatarUrl:m.senderAvatarUrl, mentions:m.mentions };
  }
  async function recentMessages(roomId: string, tx?: Database) {
    return hydrate((await (tx ? repo.within(tx) : repo).messages({roomId}, pageSize)).rows,tx);
  }
  async function withReactions(messages: Message[]) {
    const { rows } = await repo.reactions(messages.map(m => m.id));
    const profiles = await identity.publicProfiles(rows.map(r => r.user_id));
    return messages.map(message => ({
      ...message, createdAt: message.createdAt.toISOString(),
      reactions: rows.filter(r => r.message_id === message.id).map(r => ({
        reaction: r.reaction_code, userId: r.user_id, username: profiles.get(r.user_id)?.username ?? 'Deleted user',
      })),
    }));
  }
  async function page(place: Place, userId: string, before?: string, inviteCode?: string) {
    if ('groupId' in place) await groups.requireMember(place.groupId,userId);
    else {
      const denial = await rooms.readAccess(place.roomId,userId,inviteCode);
      if (denial) throw entryError(denial);
    }
    if (before && !(await repo.messageLink(place,before)).rowCount) throw missing();
    const {rows} = await repo.messages(place,pageSize+1,before);
    const messages = await hydrate(rows.slice(0,pageSize));
    return {ok:true,hasMore:rows.length>pageSize,messages:'groupId' in place
      ? messages.map(m => groupMessage(place.groupId,m)) : await withReactions(messages)};
  }

  async function send(place: Place, userId: string, input: Input,
    room?: { sender:Sender; rhythm:()=>Promise<Parameters<typeof canChat>[0]> }) {
    const {body,clientMessageId,questionId,mentionIds=[]} = input;
    const sessionId = room?.sender.sessionId ?? null;
    async function first(client: Client, tx?: Database) {
      if (!clientMessageId) return;
      const row = (await client.byClientId(userId,clientMessageId)).rows[0];
      if (!row) return;
      if ('roomId' in place ? row.room_id !== place.roomId : row.group_id !== place.groupId)
        throw new AppError('INVALID_INPUT');
      if (row.deleted_at) throw missing();
      const [message] = await hydrate([{...row,sender_user_id:userId,message_type:'text'}],tx);
      return {message,sessionId:row.session_id,isNew:false,question:undefined};
    }
    async function insert(client: Client, tx: Database, members?: string[]) {
      const row = (await client.persistChat(place,sessionId,userId,body,clientMessageId,questionId)).rows[0];
      if (!row) return;
      if (mentionIds.length) {
        const ids = mentionIds.filter(id=>id!==userId);
        const readers = 'roomId' in place ? await rooms.mentionable(place.roomId,ids,tx)
          : ids.filter(id=>members?.includes(id));
        const profiles = await identity.publicProfiles(readers,tx);
        const lower = body.toLowerCase();
        const kept = readers.filter(id=>{
          const name = profiles.get(id)?.username;
          return name && lower.includes('@'+name.toLowerCase());
        }).sort();
        if (kept.length) {
          await client.addMentions(row.id,kept);
          await recordEvents(tx,kept.map(id=>({type:'message.mentioned',userId:id,
            roomId:room?.sender.roomId,payload:{messageId:row.id}})));
        }
      }
      return (await hydrate([{...row,body,question_id:questionId ?? null,sender_user_id:userId,message_type:'text'}],tx))[0];
    }
    if (room) {
      const saved = await first(repo);
      if (saved) return saved;
      if (questionId) {
        const answer = await questions.answer(room.sender,questionId,insert);
        if (answer) return {message:answer.row,sessionId,isNew:true,question:answer.question};
        const retry = await first(repo);
        if (!retry) throw new AppError('INTERNAL');
        return retry;
      }
      const denial = canChat(await room.rhythm());
      if (denial) throw new AppError(denial);
    }
    return repo.transaction(async (client,tx)=>{
      let members;
      if ('groupId' in place) {
        await groups.lock(place.groupId,tx);
        members = (await groups.requireMember(place.groupId,userId,tx)).map(m=>m.userId);
        const saved = await first(client,tx);
        if (!allowChat(userId)) throw new AppError('RATE_LIMITED');
        if (saved) return saved;
      }
      const message = await insert(client,tx,members);
      if (message) return {message,sessionId,isNew:true,question:undefined};
      const retry = await first(client,tx);
      if (!retry) throw new AppError('INTERNAL');
      return retry;
    });
  }

  function remove(place: Place, userId: string, id: string, sender?: Sender) {
    async function work(client: Client, tx: Database) {
      let role;
      if ('groupId' in place) {
        await groups.lock(place.groupId,tx);
        const members = await groups.requireMember(place.groupId,userId,tx);
        role = members.find(m=>m.userId===userId)?.role;
      } else role = (await rooms.memberRoles([place.roomId],tx)).get(place.roomId)?.get(userId);
      const link = (await client.messageLink(place,id)).rows[0];
      if (!link) throw missing();
      if (sender && link.question_id && link.session_id)
        await client.lockQuestion(sender.roomId,link.session_id,link.question_id,true);
      if (!canDelete({isAuthor:await client.isSender(id,userId),isHost:role==='host'||role==='owner',isModerator:role==='moderator'}))
        throw new AppError('NOT_YOUR_MESSAGE','You cannot delete this message.',403);
      const changed = (await client.deleteMessage(place,id)).rows[0];
      if (!changed) return;
      const question = changed.question_id && sender && link.session_id===sender.sessionId
        ? (await questions.load(sender.sessionId,changed.question_id,tx))[0] : undefined;
      return {question};
    }
    return sender ? questions.messageCommand(sender,work) : repo.transaction(work);
  }

  return {
    recentMessages,
    messagesWithReactions: async (roomId:string)=>withReactions(await recentMessages(roomId)),
    history: (roomId:string,userId:string,before?:string,code?:string)=>page({roomId},userId,before,code),
    groupHistory: (groupId:string,userId:string,before?:string)=>page({groupId},userId,before),
    deleteMessage: (sender:Sender,id:string)=>remove({roomId:sender.roomId},sender.user.id,id,sender),
    deleteGroupMessage: (groupId:string,userId:string,id:string)=>remove({groupId},userId,id),
    async sendGroup(groupId:string,userId:string,input:GroupMessageInput) {
      const {message,isNew} = await send({groupId},userId,input);
      return {message:groupMessage(groupId,message),isNew};
    },
    async sendChat(sender:Sender,input:Input,rhythm:()=>Promise<Parameters<typeof canChat>[0]>) {
      const {message,sessionId,isNew,question} = await send({roomId:sender.roomId},sender.user.id,input,{sender,rhythm});
      if (!sessionId) throw new AppError('INTERNAL');
      return {isNew,question,message:{...message,roomId:sender.roomId,sessionId,createdAt:message.createdAt.toISOString(),
        messageType:'text' as const,clientMessageId:input.clientMessageId ?? null}};
    },
  };
}
