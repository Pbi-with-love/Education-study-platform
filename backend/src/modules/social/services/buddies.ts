import type { Buddies } from '@nexus/contracts';
import { access, pickBuddies, stillTrue, type Suggestion } from '../policies/policy.ts';
import { person, type Ports } from './service.ts';
import type { Repository } from '../repositories/repository.ts';

export function createBuddies(repo: Repository, {identity,rooms,sessions}: Ports) {
  function list(id: string): Promise<Buddies> {
    return repo.transaction(async (client,tx) => {
      await client.lock(id);
      await identity.checkEntryAccount(id,tx);
      const me = (await identity.matchProfiles([id],tx)).get(id);
      const on = !!me?.suggestSince;
      const reason = !on ? 'off' : !(await client.sharing(id)).length ? 'not_sharing'
        : !me.topicIds.length ? 'no_topics' : null;
      const state = await client.lockList(id,!reason);
      let nextAt = state.nextAt?.toISOString() ?? null;
      if (reason || !me?.suggestSince) return {on,reason,people:[],nextAt};

      const saved = state.due ? [] : await client.saved(id);
      const madeAt = saved[0]?.madeAt ?? state.stamp;
      // Live lists contain only undismissed rows. Check relationships for these five at most.
      const only = state.due ? null : saved.map(row=>row.userId);
      if (only?.length === 0) return {on,reason:'none',people:[],nextAt};
      const excluded = new Set([id,...await client.excluded(id,only),...await rooms.reportConnections(id,tx,only)]);
      // shortcut: sharing is checked after the limit, move it into the search if lists come out short.
      const candidates = state.due ? await identity.matchCandidates({userId:id,topicIds:me.topicIds,
        level:me.level,exclude:[...excluded],limit:200,date:state.date},tx) : [];
      const ids = only ?? candidates.map(row=>row.id);
      const profiles = await identity.matchProfiles(ids,tx,madeAt);
      const sharing = await client.sharingAmong(ids);
      for (const userId of ids) {
        if (!access(userId===id,sharing.has(userId),excluded.has(userId)).canFollow) profiles.delete(userId);
      }

      let items: Suggestion[];
      if (state.due) {
        const people = [me,...profiles.values()].flatMap(p=>p.suggestSince ? [{userId:p.userId,since:p.suggestSince}] : []);
        const days = me.timeZone ? await sessions.studyDayParts(people,me.timeZone,await rooms.publicRoomIds(tx),tx) : null;
        items = pickBuddies({...me,days:days?.get(id) ?? {}},candidates.flatMap(({id,tie})=>{
          const profile = profiles.get(id);
          return profile ? [{...profile,tie,days:days?.get(id) ?? {}}] : [];
        }),5);
        await client.replace(id,items,madeAt);
        nextAt = (await client.schedule(id,madeAt,items.length ? 7 : 1)).toISOString();
      } else {
        items = saved.flatMap(row=>{
          const them = profiles.get(row.userId);
          return them ? stillTrue(row,me,them) ?? [] : [];
        });
        // Persist losses so restoring a topic or allowing a follower cannot grow a live list.
        if (items.length !== saved.length || items.some((item,i)=>item.level !== saved[i].level ||
          item.topicIds.length !== saved[i].topicIds.length)) await client.replace(id,items,madeAt);
      }
      const names = await identity.publicProfiles(items.map(item=>item.userId),tx);
      const topics = await rooms.topicsByIds(items.flatMap(item=>item.topicIds),false,tx);
      const people = items.flatMap(({userId,topicIds,level,dayPart})=>{
        const profile = names.get(userId);
        const shared = topicIds.flatMap(id=>{
          const topic = topics.get(id);
          return topic ? [{id,name:topic.name}] : [];
        });
        return profile && shared.length ? [{person:person(userId,profile),topics:shared,level,dayPart}] : [];
      });
      return {on,reason:people.length ? null : 'none',people,nextAt};
    });
  }

  function dismiss(id: string, target: string) {
    return repo.transaction(async client=>{
      await client.lockList(id,false);
      await client.dismiss(id,target);
    });
  }
  return {list,dismiss,setSuggested:identity.setSuggested};
}
