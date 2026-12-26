import { randomInt as secureInt } from 'node:crypto';
import { deskSchema, type DeskResponse, type GroupStreakResponse, type StudyPlan, type StudyPlanResponse,
  type UnlockedAchievement } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { BADGE_ITEMS, SURPRISE_ITEMS, SURPRISE_ONE_IN, draw, ownedItems, places, slotsAllowed } from '../policies/desk.ts';
import { recordEvents } from '../../../platform/events.ts';
import { ACHIEVEMENTS, longestStreak, reachedRules } from '../policies/achievements.ts';
import type { ProgressRepository, Topic, FeedSession } from '../repositories/repository.ts';
import type { Database } from '../../../platform/db.ts';
import type { Identity } from '../../identity/index.ts';
import type { Rooms } from '../../rooms/index.ts';
import type { Sessions } from '../../sessions/index.ts';
import type { Discussion } from '../../discussion/index.ts';
import type { DomainEvent, EventHandlers } from '../../../platform/events.ts';
import { currentStreak, fillDays, mondayOf, weekStreak, WEEK_MINUTES } from '../policies/policy.ts';
import type { Groups } from '../../groups/index.ts';
export type Dependencies = {
  identity: Pick<Identity, 'publicProfiles' | 'ownProfile' | 'timeZone' | 'userIds'>;
  rooms: Pick<Rooms, 'primaryTopics' | 'roomTitles' | 'countJoinedRooms' | 'topicsByIds' | 'groupIdOf'>;
  groups: Pick<Groups, 'group' | 'members' | 'requireMember'>;
  sessions: Pick<Sessions, 'studySessions' | 'studyDays' | 'studyTotals' | 'openStaySince' | 'sessionUserIds' | 'togetherWeeks' | 'sharedFocus' | 'countGoalSessions'>;
  discussion: Pick<Discussion, 'countMessages'>;
  notifyUser: (userId: string, achievement: UnlockedAchievement) => void;
  now?: () => Date;
  randomInt?: (max: number) => number;
};
const dayIn = (timeZone: string, at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);

export function createProgressService({
  repo,
  identity,
  rooms,
  groups,
  sessions,
  discussion,
  notifyUser,
  now = () => new Date(),
  randomInt = secureInt,
}: Dependencies & { repo: ProgressRepository }) {
  async function getUserProfile(userId: string) {
    const user = await identity.ownProfile(userId);
    const roomsJoined = await rooms.countJoinedRooms(userId);
    const messagesSent = await discussion.countMessages(userId);
    const achievements = (await repo.profileAchievements(userId)).rows;
    return {
      ok: true,
      user,
      stats: { roomsJoined, messagesSent, achievementCount: achievements.length },
      achievements,
    };
  }
  async function getUserMetrics(userId: string, days: number) {
    const timeZone = await identity.timeZone(userId) ?? 'UTC';
    let daily = (await repo.daily(userId)).rows;
    const since = await sessions.openStaySince(userId);
    if (since) {
      // Nothing is stored for time still running, so those days are measured now.
      const from = dayIn(timeZone, since);
      daily = daily.filter((day) => day.date < from).concat((await sessions.studyDays(userId, timeZone, since))
        .map((day) => ({ date: day.date, minutes: day.studyMinutes, hit: day.streakDay })));
    }
    const today = dayIn(timeZone, now());
    const totals = await sessions.studyTotals(userId);
    return {
      ok: true,
      weeklyMinutes: fillDays(daily, today, days),
      totalMinutes: totals.studyMinutes,
      focusMinutes: totals.focusMinutes,
      roomsJoined: await rooms.countJoinedRooms(userId),
      currentStreak: currentStreak(daily.filter((day) => day.hit).map((day) => day.date), today),
      messagesSent: await discussion.countMessages(userId),
    };
  }

  // Replaces the stored days from the local day of `since` on; null means all of them.
  async function refreshUser(userId: string, since: Date | null, tx: Database): Promise<UnlockedAchievement[]> {
    const client = repo.within(tx);
    await client.lockUser(userId);
    const timeZone = await identity.timeZone(userId, tx);
    if (!timeZone) return [];
    await client.replaceDays(userId, since, timeZone, await sessions.studyDays(userId, timeZone, since, tx));

    const daily = (await client.daily(userId)).rows;
    const earned = (await client.profileAchievements(userId)).rows;
    const awards = await client.award(userId, reachedRules({
      rooms: await rooms.countJoinedRooms(userId, tx),
      streak: longestStreak(daily.filter(d => d.hit).map(d => d.date)),
      contributions: await discussion.countMessages(userId, tx),
      focusMinutes: (await sessions.studyTotals(userId, tx)).focusMinutes,
      goals: await sessions.countGoalSessions(userId, tx),
    }, new Set(earned.map(a => a.code))));

    const stays = await sessions.studySessions(userId, tx);
    const ids = [...new Set(stays.map(s => s.roomId))];
    const primary = await rooms.primaryTopics(ids, tx);
    const titles = await rooms.roomTitles(ids, tx);
    const topics = new Map<string, Topic>();
    const feed: FeedSession[] = [];
    for (const { sessionId, roomId, studySeconds, focusSeconds, lastEndedAt, lastEndedAtIso } of stays) {
      const id = primary.get(roomId);
      if (id) {
        const topic = topics.get(id) ?? { id, seconds: 0, sessions: 0, last: lastEndedAtIso };
        // shortcut: simultaneous rooms with the same primary topic count twice here.
        topic.seconds += studySeconds;
        topic.sessions++;
        if (lastEndedAtIso > topic.last) topic.last = lastEndedAtIso;
        topics.set(id, topic);
      }
      const study = Math.round(studySeconds / 60);
      if (study && (!since || lastEndedAt >= since))
        feed.push({ id: sessionId, room: roomId, title: titles.get(roomId)!, study,
          focus: Math.round(focusSeconds / 60), last: lastEndedAtIso });
    }
    await client.replaceTopics(userId, [...topics.values()]);
    await client.writeFeed(userId, since, feed);
    return awards;
  }

  async function live(userId: string, since: Date | null, tx: Database) {
    const awards = await refreshUser(userId, since, tx);
    await recordEvents(tx, awards.map(payload => ({ type: 'achievement.unlocked', userId, payload })));
  }

  // Not part of refreshUser: a rebuild must not draw. The caller holds the user's lock.
  async function surprise(userId: string, endedAt: string | undefined, tx: Database) {
    const timeZone = await identity.timeZone(userId, tx);
    if (!timeZone || !endedAt) return;
    const day = dayIn(timeZone, new Date(endedAt));
    const client = repo.within(tx);
    if (!await client.mayDraw(userId, day)) return;
    const item = draw((await client.found(userId)).map(row => row.key), randomInt);
    if (item !== undefined) await client.addDraw(userId, day, item);
  }

  async function getDesk(userId: string): Promise<DeskResponse> {
    const { slots, isVisible, surprisesOn } = await repo.desk(userId);
    const badges = (await repo.profileAchievements(userId)).rows.length;
    const rows = await repo.found(userId);
    const found = rows.flatMap(({ key, at }) => {
      const item = SURPRISE_ITEMS.find(item => item.key === key);
      return item ? [{ ...item, foundAt: at.toISOString() }] : [];
    });
    return { ok: true, desk: { slots: places(slots), isVisible,
      badgeItems: BADGE_ITEMS.map(item => ({ ...item, isMine: badges >= item.badgesNeeded })),
      surprises: { on: surprisesOn, oneIn: SURPRISE_ONE_IN, found, left: SURPRISE_ITEMS.length - found.length } } };
  }

  async function putDesk(userId: string, body: unknown) {
    const parsed = deskSchema.safeParse(body);
    if (!parsed.success) throw new AppError('INVALID_INPUT');
    await repo.transaction(async (client, tx) => {
      await client.lockUser(userId);
      // The account may have been deleted while we waited.
      if (!await identity.timeZone(userId, tx)) throw new AppError('UNAUTHENTICATED');
      const { slots } = parsed.data;
      if (slots) {
        const badges = (await client.profileAchievements(userId)).rows.length;
        const found = (await client.found(userId)).map(row => row.key);
        if (!slotsAllowed(slots, ownedItems(badges, found))) throw new AppError('INVALID_INPUT');
      }
      await client.saveDesk(userId, parsed.data);
    });
    return getDesk(userId);
  }

  // What others may see, once social has said they may see anything.
  async function visibleDesk(userId: string) {
    const { slots, isVisible } = await repo.desk(userId);
    const shown = places(slots);
    return isVisible && shown.some(Boolean) ? shown : null;
  }

  const attendance = ({ userId, payload }: DomainEvent, tx: Database) =>
    live(userId!, new Date(payload.joinedAt as string), tx);

  // Stored once per cycle and never changed; members as they are when the event is handled.
  async function measureFocus({ roomId, payload }: DomainEvent, tx: Database) {
    const groupId = await rooms.groupIdOf(roomId!, tx);
    if (!groupId) return;
    const { cycleId, startedAt, endedAt } = payload as { cycleId: string; startedAt: string; endedAt: string };
    const members = (await groups.members(groupId, tx)).map(({ userId, joinedAt }) => ({ userId, since: joinedAt }));
    const seconds = await sessions.sharedFocus(cycleId, members, tx);
    if (seconds > 0) await repo.within(tx).addGroupFocus(cycleId, groupId, startedAt, endedAt, seconds);
  }

  // Computed from the stays as they are now, so twice, late or out of order changes nothing.
  async function countGroupWeeks({ roomId, sessionId }: DomainEvent, tx: Database) {
    const groupId = await rooms.groupIdOf(roomId!, tx);
    if (!groupId) return;
    const { timeZone } = await groups.group(groupId, tx);
    const members = (await groups.members(groupId, tx)).map(({ userId, joinedAt }) => ({ userId, since: joinedAt }));
    const weeks = await sessions.togetherWeeks(sessionId!, members, timeZone, WEEK_MINUTES, tx);
    await repo.within(tx).addGroupWeeks(groupId, weeks);
  }

  async function getGroupStreak(groupId: string, userId: string): Promise<GroupStreakResponse> {
    await groups.requireMember(groupId, userId);
    const { timeZone } = await groups.group(groupId);
    const streak = weekStreak(await repo.groupWeeks(groupId), mondayOf(dayIn(timeZone, now())));
    return { ok: true, streak: { ...streak, timeZone } };
  }
  const eventHandlers: EventHandlers = {
    'user.timezone_changed': ({ userId }, tx) => live(userId!, null, tx),
    'session.joined': attendance,
    'session.left': async (event, tx) => {
      await countGroupWeeks(event, tx);
      await attendance(event, tx);
    },
    'focus.completed': async (event, tx) => {
      const { sessionId, payload } = event;
      await countGroupWeeks(event, tx);
      await measureFocus(event, tx);
      const since = new Date(payload.startedAt as string);
      const users = (await sessions.sessionUserIds(sessionId!, tx)).toSorted();
      // Lock the whole group before inserting shared achievement definitions.
      // Otherwise we could hold a definition while waiting for a user who needs it.
      if (users.length > 1) await repo.within(tx).lockGroup(users);
      for (const userId of users) {
        await live(userId, since, tx);
        await surprise(userId, payload.endedAt as string | undefined, tx);
      }
    },
    // The award and its event have committed before this event becomes visible.
    'achievement.unlocked': async ({ userId, payload }: DomainEvent & { payload: UnlockedAchievement }) => {
      notifyUser(userId!, payload);
    },
  };

  async function rebuild() {
    const userIds = await identity.userIds();
    for (const userId of userIds) await repo.transaction((_, tx) => refreshUser(userId, null, tx));
    return userIds.length;
  }

  async function getSkillTree(userId: string) {
    const result = await repo.skills(userId);
    const topics = await rooms.topicsByIds(result.rows.map((row) => row.topic_id));

    return {
      ok: true,
      skills: result.rows.map((r) => ({
        ...topics.get(r.topic_id)!,
        proficiencyScore: Number(r.proficiency_score || 0),
        confidenceScore: Number(r.confidence_score || 0),
        sessionsJoined: Number(r.sessions_joined || 0),
        totalMinutes: Number(r.total_minutes || 0),
      })).sort((a, b) => b.totalMinutes - a.totalMinutes || a.name.localeCompare(b.name)),
    };
  }

  async function getUserFeed(userId: string) {
    const result = await repo.feed(userId);

    const actors = await identity.publicProfiles(result.rows.flatMap((row) => row.actor_user_id ?? []));
    return {
      ok: true,
      feed: result.rows.map(({ actor_user_id, ...row }) => {
        const actor = actor_user_id ? actors.get(actor_user_id) : undefined;
        return {
          ...row,
          actor_name: actor?.displayName ?? null,
          actor_avatar: actor?.avatarUrl ?? null,
        };
      }),
    };
  }

  async function getUserAchievements(userId: string) {
    const result = await repo.achievements(userId);

    const earned = new Set(result.rows.map(row => row.code));
    const open = ACHIEVEMENTS.filter(rule => !earned.has(rule.code))
      .map(({ code, name, description, rarity }) => ({ code, name, description, rarity }));
    return { ok: true, achievements: result.rows, open };
  }

  async function getStudyPlan(userId: string): Promise<StudyPlanResponse> {
    const plan = await repo.studyPlan(userId) ?? { version: 0, items: [], currentId: null };
    return { ok: true, plan };
  }

  async function putStudyPlan(userId: string, plan: StudyPlan): Promise<StudyPlanResponse> {
    if (!await repo.saveStudyPlan(userId, plan)) {
      throw new AppError('INVALID_STATE', 'Your study plan changed. Reload it before saving again.', 409);
    }
    return { ok: true, plan: { ...plan, version: plan.version + 1 } };
  }

  return {
    eventHandlers,
    rebuild,
    getGroupStreak,
    getUserMetrics,
    getUserProfile,
    getSkillTree,
    getUserFeed,
    getUserAchievements,
    getDesk,
    putDesk,
    visibleDesk,
    getStudyPlan,
    putStudyPlan,
  };
}
export type ProgressService = ReturnType<typeof createProgressService>;
