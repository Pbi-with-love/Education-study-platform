import type { Ranking } from '@nexus/contracts';
import { rank, rankedMinutes } from '../policies/policy.ts';
import { person, type Ports } from './service.ts';
import type { Repository } from '../repositories/repository.ts';

export function createRanking(repo: Repository, {identity,sessions}: Ports) {
  async function set(id: string, on: boolean) {
    await repo.transaction(async (client,tx) => {
      await client.lock(id);
      await identity.checkEntryAccount(id,tx);
      await client.setRanking(id,on);
    });
  }

  async function get(id: string, now: Date): Promise<Ranking> {
    const from = new Date(now);
    from.setUTCHours(0,0,0,0);
    from.setUTCDate(from.getUTCDate()-(from.getUTCDay()+6)%7);
    const to = new Date(+from+7*86400000);
    const week = {startsAt:from.toISOString(),endsAt:to.toISOString()};
    const people = await repo.rankingPeople(id);
    if (!people.length) return {week,on:false,me:null,top:[]};

    const hidden = await identity.suspendedIds(people.map(p=>p.userId));
    const active = people.filter(p=>!hidden.has(p.userId));
    const minutes = rankedMinutes(await sessions.completedFocus(active,from,to));
    const profiles = await identity.publicProfiles(active.map(p=>p.userId));
    const rows = active.flatMap(({userId})=>{
      const profile = profiles.get(userId);
      return profile ? [{person:person(userId,profile),minutes:minutes.get(userId) ?? 0}] : [];
    });
    return {week,on:true,...rank(id,rows)};
  }
  return {set,get};
}
