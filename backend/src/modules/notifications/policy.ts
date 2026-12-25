import type { NotificationType } from '@nexus/contracts';

/** Which types exist, and whether one is on for a person who never chose. */
export const defaults: Record<NotificationType, boolean> = {
  mention: true, question_answered: true, answer_accepted: true, group_session_started: true, group_invited: true,
  note_public_asked: true, board_question_answered: true,
};

export function settingsFor(saved: Record<string, unknown> | undefined) {
  const settings = { ...defaults };
  for (const type of Object.keys(defaults) as NotificationType[])
    if (typeof saved?.[type] === 'boolean') settings[type] = saved[type];
  return settings;
}
