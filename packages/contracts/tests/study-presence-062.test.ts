import { expect, test } from 'vitest';
import { clientEventSchemas, type LiveParticipant, type Participant, type ServerToClientEvents } from '../src/index.ts';

const roomId = 'c0a80101-1234-4321-8123-123456789abc';

test('legacy inputs and participant output types work without study presence', () => {
  expect(clientEventSchemas['room:join'].parse({ roomId })).toEqual({ roomId });
  expect(clientEventSchemas['participant:status'].parse({ roomId, status: 'coding' }))
    .toEqual({ roomId, status: 'coding' });
  expect(clientEventSchemas['participant:status'].safeParse({ roomId }).success).toBe(false);

  const participant: Participant = {
    socketId: 'socket', userId: roomId, username: 'student', displayName: 'Student', avatarUrl: '',
    headline: '', level: 1, isMicOn: false, isCameraOn: false, isScreenSharing: false, status: 'reading',
  };
  const away: LiveParticipant = { ...participant, role: 'member', connected: false, socketId: null };
  expect(away).not.toHaveProperty('studyPresence');
  const present: Parameters<ServerToClientEvents['participant:updated']>[0] = {
    roomId, participant: { ...participant, role: 'member', connected: true, studyPresence: { availability: 'away' } },
  };
  expect(present.participant.studyPresence).toEqual({ availability: 'away' });
});

test.each(['room:join', 'participant:status'] as const)('%s retains optional activity and trims it', (event) => {
  const schema = clientEventSchemas[event];
  const activity = '📚'.repeat(40);
  for (const availability of ['focusing', 'available', 'need_help', 'break', 'away']) {
    const input = { roomId, status: 'coding', studyPresence: { availability, activity: '  ' + activity + '  ' } };
    expect(schema.parse(input)).toEqual({ ...input, studyPresence: { availability, activity } });
  }
  expect(schema.parse({ roomId, status: 'reading', studyPresence: { availability: 'break' } }))
    .toEqual({ roomId, status: 'reading', studyPresence: { availability: 'break' } });
});

test.each(['room:join', 'participant:status'] as const)('%s rejects invalid study presence', (event) => {
  const schema = clientEventSchemas[event];
  const invalid = [
    { availability: 'offline' },
    { availability: 'away', activity: '  ' },
    { availability: 'away', activity: '\tCoding' },
    { availability: 'away', activity: 'Read\x7fing' },
    { availability: 'away', activity: 'Read\u0085ing' },
    { availability: 'away', activity: '📚'.repeat(40) + 'x' },
  ];
  expect(invalid.map(studyPresence => schema.safeParse({ roomId, status: 'reading', studyPresence }).success))
    .toEqual(invalid.map(() => false));
});
