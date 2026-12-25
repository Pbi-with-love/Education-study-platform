import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import type { PomodoroState, Question, RoomSnapshot } from '@nexus/contracts';
import { toast } from 'sonner';
import { expect } from 'vitest';
import App from '../../src/App';
import { setAccessToken } from '../../src/lib/http';
import { enterThroughPreview } from './entry';
import type { FakeSocket } from './fake-socket';
import { installFetchStub } from './fetch-stub';
import {
  fixtureJoinResponse,
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixtureSessionSummary,
  fixtureSkillTree,
  fixtureSnapshot,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from './fixtures';
import { defaultBoardRoutes } from './board';
import { defaultSocialRoutes } from './social';

export const ROOM_PATH = '/rooms/dsa-graph-sprint';

/** Everything <App /> may ask for, signed in as fixtureUser. */
export function installAppStub() {
  setAccessToken(null);
  toast.dismiss();
  return installFetchStub({
    'POST /api/auth/refresh': {
      status: 200,
      body: { ok: true, accessToken: 'tok-user-1', user: fixtureUser },
    },
    'GET /api/auth/me': { status: 200, body: { ok: true, user: fixtureUser } },
    'GET /api/rooms': { status: 200, body: fixtureLobby },
    'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
    'GET /api/topics/trending': { status: 200, body: fixtureTrendingTopics },
    'GET /api/rooms/knowledge-feed': { status: 200, body: fixtureKnowledgeFeed },
    'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
    'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
    'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
    'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
    'GET /api/users/feed': { status: 200, body: fixtureUserFeed },
    'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
    'POST /api/rooms/room-1/leave': { status: 200, body: { ok: true, message: 'Left.' } },
    'GET /api/sessions/session-1/summary': { status: 200, body: fixtureSessionSummary },
    ...defaultSocialRoutes,
    ...defaultBoardRoutes,
  });
}

export function renderAt(path: string) {
  window.history.pushState(null, '', path);
  return render(<App />);
}

export function snapshotWith(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return { ...fixtureSnapshot, serverTime: Date.now(), ...overrides };
}

export async function answerJoin(socket: FakeSocket, overrides: Partial<RoomSnapshot> = {}) {
  await waitFor(() => expect(socket.pendingAcks.some((p) => p.event === 'room:join')).toBe(true));
  await act(async () => {
    socket.answerJoin(snapshotWith(overrides));
  });
}

/** Preview screen -> in the room with the given snapshot. */
export async function enterRoom(
  user: UserEvent,
  socket: FakeSocket,
  { snapshot = {}, silent = false }: { snapshot?: Partial<RoomSnapshot>; silent?: boolean } = {},
) {
  const view = renderAt(ROOM_PATH);
  await enterThroughPreview(user, { silent });
  await answerJoin(socket, { isLurker: silent, ...snapshot });
  expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  return view;
}

/** Drop the connection and come back with the given snapshot. */
export async function dropAndReturn(socket: FakeSocket, overrides: Partial<RoomSnapshot> = {}) {
  await act(async () => {
    socket.connected = false;
    socket.trigger('disconnect', 'transport close');
  });
  await waitFor(
    () => expect(socket.pendingAcks.some((p) => p.event === 'room:join')).toBe(true),
    { timeout: 4_000 },
  );
  await act(async () => {
    socket.answerJoin(snapshotWith(overrides));
  });
}

export function runningTimer(
  cycleType: PomodoroState['cycleType'] = 'focus',
  overrides: Partial<PomodoroState> = {},
): PomodoroState {
  return {
    status: 'running',
    cycleType,
    roomId: 'room-1',
    endsAt: Date.now() + 25 * 60_000,
    remainingMs: 25 * 60_000,
    ...overrides,
  };
}

export async function sendTimer(socket: FakeSocket, timer: PomodoroState) {
  await act(async () => {
    socket.trigger('pomodoro:sync', timer);
  });
}

export async function endTimer(socket: FakeSocket, cycleType: PomodoroState['cycleType'] = 'focus') {
  await act(async () => {
    socket.trigger('pomodoro:ended', { roomId: 'room-1', cycleType });
  });
}

export async function emit(socket: FakeSocket, event: string, payload: unknown) {
  await act(async () => {
    socket.trigger(event, payload);
  });
}

export const sent = (socket: FakeSocket, event: string) =>
  socket.emitted.filter((e) => e.event === event).map((e) => e.args[0]);

export function makeQuestion(id: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    body: `Question ${id}`,
    isAnonymous: false,
    author: {
      userId: fixtureOtherUser.id,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: fixtureOtherUser.avatarUrl,
    },
    createdAt: '2026-12-20T10:00:00.000Z',
    voteCount: 0,
    answerCount: 0,
    acceptedAnswer: null,
    ...overrides,
  };
}
