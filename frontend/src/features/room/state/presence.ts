import type { ParticipantStatus } from '@nexus/contracts';
import {
  ACTIVITY_MAX_LENGTH,
  AVAILABILITY_CONFIG,
  GROUP_STATUS_SUMMARY_ORDER,
} from '../constants';
import type { StudyAvailability, StudyPresence } from '../types';

const VALID_AVAILABILITIES: ReadonlySet<string> = new Set<StudyAvailability>([
  'focusing',
  'available',
  'need_help',
  'break',
  'away',
]);

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

export function normalizeStudyPresence(presence: StudyPresence): StudyPresence {
  const activity = presence.activity?.trim();
  return activity ? { availability: presence.availability, activity } : { availability: presence.availability };
}

export function resolveStudyPresence(
  participant: { status?: ParticipantStatus; studyPresence?: StudyPresence } | null | undefined,
): StudyPresence {
  const raw = participant?.studyPresence;
  if (raw && VALID_AVAILABILITIES.has(raw.availability)) {
    return normalizeStudyPresence(raw);
  }
  if (participant?.status === 'stuck') {
    return { availability: 'need_help' };
  }
  return { availability: 'focusing' };
}

export function toLegacyStatus(presence: StudyPresence): ParticipantStatus {
  if (presence.availability === 'need_help') return 'stuck';
  if (presence.activity === 'Coding') return 'coding';
  return 'reading';
}

export function validateActivity(
  raw: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Enter an activity before sharing.' };
  }
  if (trimmed.length > ACTIVITY_MAX_LENGTH) {
    return {
      ok: false,
      error: `Activity must be ${ACTIVITY_MAX_LENGTH} characters or fewer.`,
    };
  }
  if (hasControlCharacters(trimmed)) {
    return { ok: false, error: 'Activity cannot contain control characters.' };
  }
  return { ok: true, value: trimmed };
}

export function buildGroupStatusSummary(
  participants: ReadonlyArray<{
    connected: boolean;
    status?: ParticipantStatus;
    studyPresence?: StudyPresence;
  }>,
): string {
  const connected = participants.filter((p) => p.connected);
  if (connected.length === 0) {
    return 'Nobody else is here yet.';
  }
  const counts = new Map<StudyAvailability, number>();
  for (const p of connected) {
    const { availability } = resolveStudyPresence(p);
    counts.set(availability, (counts.get(availability) ?? 0) + 1);
  }
  return GROUP_STATUS_SUMMARY_ORDER.map((availability) => ({
    availability,
    count: counts.get(availability) ?? 0,
  }))
    .filter(({ count }) => count > 0)
    .map(({ availability, count }) => `${count} ${AVAILABILITY_CONFIG[availability].label}`)
    .join(', ');
}
