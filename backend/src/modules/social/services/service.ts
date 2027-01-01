import { activityKinds, type ActivityKind, type FeedItem, type Sharing, type Slots } from '@nexus/contracts';
import type { Identity, PublicProfile } from '../../identity/index.ts';
import type { Rooms } from '../../rooms/index.ts';
import type { Sessions } from '../../sessions/index.ts';
import type { Discussion } from '../../discussion/index.ts';
import { AppError } from '../../../platform/appError.ts';
import { slidingWindow } from '../../../platform/limiter.ts';
import { access, mergePage, type Before } from '../policies/policy.ts';
import type { List, Repository } from '../repositories/repository.ts';

type People = {userId: string; since: string}[];
type StudyRow = {userId: string; id: string; at: string; roomId: string; studyMinutes: number;
  focusMinutes: number; code: string; name: string; rarity: string};
export type Ports = {
  identity: Pick<Identity, 'publicProfiles' | 'suspendedIds' | 'checkEntryAccount' | 'setSuggested' | 'matchProfiles' | 'matchCandidates'>;
  rooms: Pick<Rooms, 'primaryTopics' | 'topicsByIds' | 'publicRoomIds' | 'reportConnections' | 'friendTables'>;
  sessions: Pick<Sessions, 'reachedGoals' | 'liveSessionIds' | 'studyDayParts' | 'completedFocus'>;
  discussion: Pick<Discussion, 'publicNotesBy'>;
  visibleDesk: (userId: string) => Promise<Slots | null>;
  friendsChanged?: (userIds: string[]) => Promise<void>;
  studyActivity: (type: 'session_studied' | 'achievement_earned', people: People, before: Before,
    limit: number, only?: {roomIds: string[]; notSessionIds: string[]}) => Promise<StudyRow[]>;
};
export function person(userId: string, {username, displayName, avatarUrl}: PublicProfile) {
  return { userId, username, displayName, avatarUrl };
}

export function createService(repo: Repository, { identity, rooms, sessions, discussion, studyActivity, visibleDesk, friendsChanged }: Ports) {
  const allow = slidingWindow(20, 600_000);
  async function sharing(id: string, changes?: Partial<Sharing>) {
    return repo.transaction(async (client, tx) => {
      if (changes) {
        await client.lock(id);
        await identity.checkEntryAccount(id, tx);
        await client.save(id, changes);
      }
      const on = new Set((await client.sharing(id)).map(row => row.kind));
      return { ok: true, sharing: Object.fromEntries(activityKinds.map(kind => [kind,on.has(kind)])) };
    });
  }

  async function change(me: string, target: string, action: List | 'follow') {
    const following = action === 'follow';
    const [a,b] = following || action === 'following' ? [me,target] : [target,me];
    const written = await repo.transaction(async (client,tx) => {
      // Serialize the quota and sharing switches, including simultaneous reciprocal follows.
      for (const id of [...new Set([a,b])].sort()) await client.lock(id);
      await identity.checkEntryAccount(me,tx);
      const attempt = () => {
        if (following && !allow(me)) throw new AppError('RATE_LIMITED');
      };
      if (me === target) {
        attempt();
        throw new AppError('INVALID_TARGET','You cannot target yourself.',403);
      }
      if (action === 'following' || action === 'removed') return client.clear(a,b,action === 'removed');
      try {
        await identity.checkEntryAccount(target,tx);
      } catch (error) {
        if (!following && error instanceof AppError && error.code === 'SUSPENDED') return client.remove(a,b);
        if (error instanceof AppError && (error.code === 'SUSPENDED' || error.code === 'UNAUTHENTICATED')) {
          attempt();
          throw new AppError('USER_NOT_FOUND');
        }
        throw error;
      }
      if (!following) return client.remove(a,b);
      const state = await client.relationship(a,b);
      if (state.active) return;
      attempt();
      if (!access(false,state.shares,state.removed).canFollow)
        throw new AppError('CANNOT_FOLLOW','You cannot follow this person right now.',403);
      if (await client.full(me)) throw new AppError('FOLLOW_LIMIT','You can follow up to 500 people.',409);
      return client.follow(a,b);
    });
    // Lifting a removal changes nothing between the two.
    if (written?.rowCount && action !== 'removed') await friendsChanged?.([me,target]);
    return { ok: true };
  }

  async function profile(me: string, target: string) {
    const p = (await identity.publicProfiles([target])).get(target);
    if (!p || (await identity.suspendedIds([target])).has(target)) throw new AppError('USER_NOT_FOUND');
    const mine = await repo.relationship(me,target);
    const theirs = await repo.relationship(target,me);
    const isMe = me === target;
    const {canFollow,showCounts} = access(isMe,mine.shares,mine.removed);
    let counts = null, desk = null;
    if (showCounts) {
      const edges = await repo.edges(target);
      const hidden = await identity.suspendedIds(edges.map(row => row.id));
      const active = edges.filter(row => !hidden.has(row.id));
      const following = active.filter(row => row.outgoing).length;
      counts = { following, followers: active.length-following };
      desk = await visibleDesk(target);
    }
    return { ok: true, profile: { person: person(target,p), isMe, isFollowing: mine.active,
      followsMe: theirs.active, canFollow, isRemoved: theirs.removed, counts, desk } };
  }

  async function list(me: string, name: List, before: Before) {
    const hidden = name === 'removed' ? [] :
      await identity.suspendedIds((await repo.edges(me)).map(row => row.id));
    const {items,nextCursor} = mergePage([await repo.list(me,name,before,[...hidden])],20);
    const profiles = await identity.publicProfiles(items.map(row => row.userId));
    return { ok: true, nextCursor, people: items.flatMap(({userId,at}) => {
      const p = profiles.get(userId);
      return p ? [{ person: person(userId,p), since: at }] : [];
    }) };
  }

  async function feed(me: string, before: Before) {
    const rows = await repo.sharedBy(me);
    const hidden = await identity.suspendedIds([...new Set(rows.map(row => row.userId))]);
    const people = (kind: ActivityKind) => rows.filter(row => row.kind === kind && !hidden.has(row.userId));
    const study = people('sessions'), goals = people('goals'), awards = people('achievements'), notes = people('notes');
    // shortcut: loads all public room ids, use a join table or a flag above about 10,000.
    const roomIds = study.length || goals.length ? await rooms.publicRoomIds() : [];
    const studied = study.length ? await studyActivity('session_studied',study,before,21,{
      roomIds, notSessionIds: await sessions.liveSessionIds(study.map(row => row.userId)),
    }) : [];
    const reached = goals.length ? await sessions.reachedGoals(goals,before,21,roomIds) : [];
    const earned = awards.length ? await studyActivity('achievement_earned',awards,before,21) : [];
    const published = notes.length ? await discussion.publicNotesBy(notes,before,21) : [];
    const candidates = [
      ...studied.map(row => ({...row,kind:'sessions' as const})),
      ...reached.map(row => ({...row,kind:'goals' as const})),
      ...earned.map(row => ({...row,kind:'achievements' as const})),
      ...published.map(row => ({...row,kind:'notes' as const})),
    ];
    const page = mergePage([candidates],20);
    const profiles = await identity.publicProfiles(page.items.flatMap(row =>
      row.kind === 'notes' ? [row.userId,row.senderId] : [row.userId]));
    const primary = await rooms.primaryTopics(page.items.flatMap(row => row.kind === 'sessions' ? [row.roomId] : []));
    const topics = await rooms.topicsByIds([...primary.values()]);
    const items: FeedItem[] = [];
    for (const row of page.items) {
      const p = profiles.get(row.userId);
      if (!p) continue;
      const common = { id: row.id, at: row.at, person: person(row.userId,p) };
      const {kind} = row;
      switch (kind) {
        case 'sessions': {
          const id = primary.get(row.roomId);
          const topic = id && topics.get(id);
          items.push({...common,kind,studyMinutes: row.studyMinutes,focusMinutes: row.focusMinutes,
            topic: id && topic ? {id,name: topic.name} : null});
          break;
        }
        case 'goals': items.push({...common,kind,count: row.count}); break;
        case 'achievements': items.push({...common,kind,code: row.code,name: row.name,rarity: row.rarity}); break;
        case 'notes':
          if (profiles.has(row.senderId)) {
            const {note,post} = row.render(profiles);
            items.push(note ? {...common,kind,note,post:null} : {...common,kind,note:null,post:post!});
          }
      }
    }
    return { ok: true, items, nextCursor: page.nextCursor };
  }
  return { sharing, change, profile, list, feed };
}
export type Service = ReturnType<typeof createService>;
