export const ACHIEVEMENTS = [
  {
    code: 'first_room',
    name: 'First Step',
    description: 'Joined your first study room',
    rarity: 'common',
    conditionType: 'rooms',
    conditionValue: 1,
  },
  {
    code: 'five_rooms',
    name: 'Regular',
    description: 'Joined 5 different study rooms',
    rarity: 'common',
    conditionType: 'rooms',
    conditionValue: 5,
  },
  {
    code: 'ten_rooms',
    name: 'Dedicated Learner',
    description: 'Joined 10 different study rooms',
    rarity: 'rare',
    conditionType: 'rooms',
    conditionValue: 10,
  },
  {
    code: 'twenty_five_rooms',
    name: 'Study Veteran',
    description: 'Joined 25 different study rooms',
    rarity: 'epic',
    conditionType: 'rooms',
    conditionValue: 25,
  },
  // Streak achievements
  {
    code: 'streak_3',
    name: 'On a Roll',
    description: 'Maintained a 3-day study streak',
    rarity: 'common',
    conditionType: 'streak',
    conditionValue: 3,
  },
  {
    code: 'streak_7',
    name: 'Week Warrior',
    description: 'Maintained a 7-day study streak',
    rarity: 'rare',
    conditionType: 'streak',
    conditionValue: 7,
  },
  // Message achievements
  {
    code: 'messages_50',
    name: 'Communicator',
    description: 'Sent 50 messages in study rooms',
    rarity: 'common',
    conditionType: 'contributions',
    conditionValue: 50,
  },
  {
    code: 'focus_10_hours',
    name: 'Deep Focus',
    description: 'Focused for 10 hours in total',
    rarity: 'rare',
    conditionType: 'hours',
    conditionValue: 10,
  },
  {
    code: 'focus_50_hours',
    name: 'Focus Master',
    description: 'Focused for 50 hours in total',
    rarity: 'epic',
    conditionType: 'hours',
    conditionValue: 50,
  },
  {
    code: 'goal_sessions_10',
    name: 'Goal Getter',
    description: 'Reached a goal and completed a focus timer in 10 sessions',
    rarity: 'rare',
    conditionType: 'goals',
    conditionValue: 10,
  },
] as const;

type Values = { rooms: number; streak: number; contributions: number; focusMinutes: number; goals: number };

export function reachedRules(values: Values, earnedCodes: ReadonlySet<string>) {
  return ACHIEVEMENTS.filter(({ code, conditionType, conditionValue }) =>
    !earnedCodes.has(code) && (conditionType === 'hours'
      ? values.focusMinutes >= conditionValue * 60
      : values[conditionType] >= conditionValue));
}

export function longestStreak(days: string[]) {
  let best = 0, streak = 0, previous = 0;
  for (const day of days.toSorted()) {
    const time = Date.parse(day);
    streak = time - previous === 86_400_000 ? streak + 1 : 1;
    best = Math.max(best, streak);
    previous = time;
  }
  return best;
}
