type Ids = { roomId: string; sessionId: string };
export type SessionEvent =
  | Ids & { type: 'session.started'; userId: string }
  | Ids & { type: 'goal.completed'; userId: string; payload: { goalId: string } }
  | Ids & { type: 'session.joined'; userId: string; payload: { joinedAt: Date | string } }
  | Ids & { type: 'session.left'; userId: string; payload: { joinedAt: Date | string; leftAt: Date | string } }
  | Ids & { type: 'session.ended'; payload: { endedAt: Date | string } }
  | Ids & { type: 'focus.completed'; payload: { cycleId: string; startedAt: Date | string; endedAt: Date | string } };
