import type { LiveParticipant, Participant } from '@nexus/contracts';

type Stay = Pick<Participant, 'userId' | 'username' | 'displayName' | 'avatarUrl' | 'headline' | 'level'>
  & { seen: boolean };
type Tab = Participant | { userId: string };

export function groupTiles(tabs: Tab[], stays: Stay[], roles: Map<string, LiveParticipant['role']>) {
  const tiles = new Map<string, LiveParticipant>();
  const viewers = new Set<string>();
  for (const tab of tabs) {
    if ('socketId' in tab) {
      tiles.set(tab.userId, { ...tab, role: roles.get(tab.userId) ?? 'member', connected: true });
    } else viewers.add(tab.userId);
  }
  for (const id of tiles.keys()) viewers.delete(id);
  for (const { seen, ...person } of stays) {
    if (!seen || tiles.has(person.userId) || viewers.has(person.userId)) continue;
    tiles.set(person.userId, {
      ...person, role: roles.get(person.userId) ?? 'member', connected: false, socketId: null,
      isMicOn: false, isCameraOn: false, isScreenSharing: false, status: 'reading',
    });
  }
  return { participants: [...tiles.values()], viewerCount: viewers.size };
}
