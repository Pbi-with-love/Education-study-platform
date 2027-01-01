import { url } from './boot.ts';
import { databaseUrl } from './env.ts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, expect } from 'vitest';
export const api = request(url);
export const db = new pg.Pool({ connectionString: databaseUrl });
afterAll(() => db.end());
export const iso = expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/);
export const str = expect.any(String);
const codes: Record<string, string> = {
  'Email and password are required.': 'INVALID_INPUT',
  'Password must be at least 8 characters.': 'INVALID_INPUT',
  'Room title is required.': 'INVALID_INPUT',
  'Invalid credentials.': 'INVALID_CREDENTIALS',
  'Email is already registered.': 'EMAIL_TAKEN',
  'Username is already taken.': 'USERNAME_TAKEN',
  'Room not found.': 'ROOM_NOT_FOUND',
  'Only the room creator can close this room.': 'NOT_HOST',
  'This room is closed.': 'ROOM_CLOSED',
  'User not found.': 'UNAUTHENTICATED',
  'Invalid or expired access token.': 'UNAUTHENTICATED',
  'Access token is required.': 'UNAUTHENTICATED',
  'Refresh session is no longer valid.': 'UNAUTHENTICATED',
  'Refresh token is required.': 'UNAUTHENTICATED',
  'jwt malformed': 'UNAUTHENTICATED',
};
export const error = (message: string, code = codes[message]) => ({ ok: false, code, message });
export async function register() {
  const username = 'u' + crypto.randomUUID().slice(0, 8);
  const credentials = {
    username,
    email: username + '@example.test',
    password: 'password',
    displayName: 'Ada',
  };
  const res = await api.post('/api/auth/register').send(credentials).expect(201);
  const { user, accessToken: token } = res.body;
  return { user, token, credentials, res, auth: { Authorization: 'Bearer ' + token } };
}
export async function createRoom(account: Awaited<ReturnType<typeof register>>, topic?: string, extra?: object) {
  const res = await api
    .post('/api/rooms')
    .set(account.auth)
    .send({ title: 'Graphs', topic, ...extra })
    .expect(201);
  expect(res.body.ok).toBe(true);
  return res.body.room;
}
/** Frees the account's chair but leaves the session open: one live seat per account (091). */
export async function vacate(account: Awaited<ReturnType<typeof register>>) {
  await db.query(`UPDATE session_participants SET left_at=greatest(joined_at,last_seen_at)
    WHERE user_id=$1 AND left_at IS NULL`, [account.user.id]);
}
export async function createAndVacate(...args: Parameters<typeof createRoom>) {
  const room = await createRoom(...args);
  await vacate(args[0]);
  return room;
}
export async function message(roomId: string, sessionId: string) {
  const { rows } = await db.query(
    "INSERT INTO room_messages(room_id,session_id,body,message_type) VALUES($1,$2,'hello','text') RETURNING id",
    [roomId, sessionId],
  );
  return rows[0].id;
}
