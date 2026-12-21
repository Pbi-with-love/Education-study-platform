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
export const error = (message: string) => ({ ok: false, message });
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
export async function createRoom(account: Awaited<ReturnType<typeof register>>, topic?: string) {
  const res = await api.post('/api/rooms').set(account.auth).send({ title: 'Graphs', topic }).expect(201);
  expect(res.body.ok).toBe(true);
  return res.body.room;
}
export async function message(roomId: string, sessionId: string) {
  const { rows } = await db.query(
    "INSERT INTO room_messages(room_id,session_id,body,message_type) VALUES($1,$2,'hello','ai') RETURNING id",
    [roomId, sessionId],
  );
  return rows[0].id;
}
