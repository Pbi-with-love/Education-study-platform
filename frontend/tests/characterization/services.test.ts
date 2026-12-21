import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getAccessToken, setAccessToken } from '../../src/lib/http';
import { getMe, login, logout, register, restoreSession } from '../../src/services/authService';
import {
  createRoom,
  getLastSession,
  getRoomLobby,
  joinRoom,
  leaveRoom,
} from '../../src/services/roomService';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixturePublicRoom,
  fixtureUser,
} from '../helpers/fixtures';

describe('services characterization', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken(null);
    stub = installFetchStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  describe('authService', () => {
    it('register posts payload and stores accessToken', async () => {
      stub.setRoute('POST', '/api/auth/register', {
        status: 201,
        body: { ok: true, accessToken: 'reg-tok', user: fixtureUser },
      });

      const payload = {
        email: 'alex@example.com',
        password: 'password123',
        username: 'alexrivera',
        displayName: 'Alex Rivera',
      };
      const res = await register(payload);

      expect(res.user).toEqual(fixtureUser);
      expect(getAccessToken()).toBe('reg-tok');
      expect(stub.calls[0]).toMatchObject({
        method: 'POST',
        path: '/api/auth/register',
        jsonBody: payload,
      });
    });

    it('login posts credentials and stores accessToken', async () => {
      stub.setRoute('POST', '/api/auth/login', {
        status: 200,
        body: { ok: true, accessToken: 'login-tok', user: fixtureUser },
      });

      const payload = { email: 'alex@example.com', password: 'password123' };
      const res = await login(payload);

      expect(res.accessToken).toBe('login-tok');
      expect(getAccessToken()).toBe('login-tok');
      expect(stub.calls[0]).toMatchObject({
        method: 'POST',
        path: '/api/auth/login',
        jsonBody: payload,
      });
    });

    it('restoreSession posts /api/auth/refresh and stores accessToken', async () => {
      stub.setRoute('POST', '/api/auth/refresh', {
        status: 200,
        body: { ok: true, accessToken: 'restored-tok', user: fixtureUser },
      });

      const res = await restoreSession();

      expect(res.user).toEqual(fixtureUser);
      expect(getAccessToken()).toBe('restored-tok');
      expect(stub.calls[0]).toMatchObject({
        method: 'POST',
        path: '/api/auth/refresh',
      });
    });

    it('getMe fetches GET /api/auth/me', async () => {
      setAccessToken('tok-me');
      stub.setRoute('GET', '/api/auth/me', {
        status: 200,
        body: { ok: true, user: fixtureUser },
      });

      const res = await getMe();

      expect(res.user).toEqual(fixtureUser);
      expect(stub.calls[0]).toMatchObject({
        method: 'GET',
        path: '/api/auth/me',
      });
    });

    it('logout clears accessToken even when the request fails', async () => {
      setAccessToken('tok-to-clear');
      stub.setRoute('POST', '/api/auth/logout', {
        status: 500,
        body: { ok: false, message: 'Server error' },
      });

      await expect(logout()).rejects.toThrow('Server error');
      expect(getAccessToken()).toBeNull();
      expect(stub.calls[0]).toMatchObject({
        method: 'POST',
        path: '/api/auth/logout',
      });
    });
  });

  describe('roomService', () => {
    beforeEach(() => {
      setAccessToken('room-tok');
    });

    it('getRoomLobby fetches GET /api/rooms', async () => {
      stub.setRoute('GET', '/api/rooms', { status: 200, body: fixtureLobby });
      const res = await getRoomLobby();
      expect(res).toEqual(fixtureLobby);
      expect(stub.calls[0]).toMatchObject({ method: 'GET', path: '/api/rooms' });
    });

    it('createRoom posts payload to POST /api/rooms', async () => {
      stub.setRoute('POST', '/api/rooms', {
        status: 201,
        body: { ok: true, room: fixturePublicRoom },
      });
      const payload = { title: 'DSA - Graph Sprint', topic: 'Algorithms', description: 'Focus' };
      const res = await createRoom(payload);
      expect(res.room.id).toBe('room-1');
      expect(stub.calls[0]).toMatchObject({
        method: 'POST',
        path: '/api/rooms',
        jsonBody: payload,
      });
    });

    it('joinRoom posts to POST /api/rooms/:roomId/join', async () => {
      stub.setRoute('POST', '/api/rooms/room-1/join', {
        status: 200,
        body: fixtureJoinResponse,
      });
      const res = await joinRoom('room-1');
      expect(res.sessionId).toBe('session-1');
      expect(stub.calls[0]).toMatchObject({
        method: 'POST',
        path: '/api/rooms/room-1/join',
      });
    });

    it('leaveRoom posts sessionId to POST /api/rooms/:roomId/leave', async () => {
      stub.setRoute('POST', '/api/rooms/room-1/leave', {
        status: 200,
        body: { ok: true, message: 'Left room successfully.' },
      });
      const res = await leaveRoom('room-1', 'session-1');
      expect(res.ok).toBe(true);
      expect(stub.calls[0]).toMatchObject({
        method: 'POST',
        path: '/api/rooms/room-1/leave',
        jsonBody: { sessionId: 'session-1' },
      });
    });

    it('getLastSession fetches GET /api/users/last-session', async () => {
      stub.setRoute('GET', '/api/users/last-session', {
        status: 200,
        body: fixtureLastSession,
      });
      const res = await getLastSession();
      expect(res.room?.id).toBe('room-2');
      expect(stub.calls[0]).toMatchObject({
        method: 'GET',
        path: '/api/users/last-session',
      });
    });
  });
});
