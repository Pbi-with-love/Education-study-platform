import type { Goal, GoalInput, LiveParticipant } from '@nexus/contracts';

export interface LeftEarlierGoalRow {
  userId: string;
  name: string;
  goals: Goal[];
}

export interface GoalRowsResult {
  mine: Goal[];
  present: Record<string, Goal[]>;
  leftEarlier: LeftEarlierGoalRow[];
}

export interface GoalFormItem {
  id?: string;
  text: string;
}

/** Partition room goals into mine, currently present participants, and leavers. */
export function goalRows(
  goalsByUserId: Record<string, Goal[]>,
  participants: readonly LiveParticipant[],
  meId: string,
  seenNames?: Record<string, string>,
): GoalRowsResult {
  const mine = goalsByUserId[meId] ?? [];
  const presentIds = new Set(participants.map((p) => p.userId));
  const present: Record<string, Goal[]> = {};
  const leftEarlier: LeftEarlierGoalRow[] = [];

  for (const p of participants) {
    if (p.userId === meId) continue;
    const goals = goalsByUserId[p.userId];
    if (goals && goals.length > 0) {
      present[p.userId] = goals;
    }
  }

  for (const [userId, goals] of Object.entries(goalsByUserId)) {
    if (userId === meId || presentIds.has(userId) || goals.length === 0) {
      continue;
    }
    leftEarlier.push({
      userId,
      name: seenNames?.[userId] || 'Someone who left',
      goals,
    });
  }

  return { mine, present, leftEarlier };
}

/** Build a `goal:set` payload from form entries, dropping empty rows and unknown ids. */
export function toGoalPayload(
  form: readonly GoalFormItem[],
  knownIds?: ReadonlySet<string>,
): GoalInput[] {
  const out: GoalInput[] = [];
  for (const item of form) {
    const text = item.text.trim();
    if (!text) continue;
    const keepId = Boolean(item.id && (!knownIds || knownIds.has(item.id)));
    out.push(keepId ? { id: item.id, text } : { text });
    if (out.length >= 3) break;
  }
  return out;
}

/** Format completed goal count summary text (e.g. "1 of 3 done"). */
export function goalProgressText(goals: readonly Goal[]): string {
  const done = goals.filter((g) => g.done).length;
  return `${done} of ${goals.length} done`;
}
