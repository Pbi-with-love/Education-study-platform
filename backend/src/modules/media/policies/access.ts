export type MediaKind = 'main' | 'screen';

export type Admission = {
  sessionId: string;
  revision: number;
  role: 'watch' | 'host' | 'moderator' | 'member';
};

export function sameAdmission(previous: Admission, current: Admission) {
  return previous.sessionId === current.sessionId && previous.role === current.role &&
    (current.role !== 'watch' || previous.revision === current.revision);
}
