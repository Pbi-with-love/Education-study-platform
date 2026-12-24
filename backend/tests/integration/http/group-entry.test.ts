import { expect, test } from 'vitest';
import { api, db, register, error, iso, str } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl, invite, linkFor, roster, state, type Account } from '../../helpers/groups.ts';

const invalid = error('This invite is no longer valid.', 'INVITE_INVALID');
const notFound = error('Group not found.', 'GROUP_NOT_FOUND');
const full = error('The group is full.', 'GROUP_FULL');
const join = (id: string, who: Account, inviteCode?: string) =>
  api.post(gurl(id, '/join')).set(who.auth).send(inviteCode === undefined ? {} : { inviteCode });
const preview = (id: string, who: Account, code?: string) =>
  api.get(gurl(id, '/preview')).set(who.auth).query(code === undefined ? {} : { inviteCode: code });

test('link: valid for seven days and any number of people', async () => {
  const owner = await register(), group = await createGroup(owner);
  const res = await api.post(gurl(group.id, '/invite-link')).set(owner.auth).expect(201);
  expect(res.body).toEqual({ ok: true, inviteLink: { code: str, expiresAt: iso } });
  const { code, expiresAt } = res.body.inviteLink;
  expect(code).toMatch(/^[\w-]{22}$/);
  expect(Math.abs(Date.parse(expiresAt) - Date.now() - 7 * 86_400_000)).toBeLessThan(60_000);
  for (const who of [await register(), await register()]) {
    const { body } = await join(group.id, who, code).expect(200);
    expect(body.group).toMatchObject({ id: group.id, inviteLink: null });
    expect(body.group.members).toContainEqual(expect.objectContaining({ userId: who.user.id, role: 'member' }));
    // Already a member: nothing changes, whatever the code.
    const before = await state(group.id);
    await join(group.id, who, code).expect(200);
    await join(group.id, who, 'bad').expect(200);
    await join(group.id, who).expect(200);
    expect(await state(group.id)).toEqual(before);
  }
});

test('every bad code gets one identical body', async () => {
  const owner = await register(), who = await register();
  const group = await createGroup(owner), other = await createGroup(owner);
  const replaced = await linkFor(group.id, owner), current = await linkFor(group.id, owner);
  const foreign = await linkFor(other.id, owner);
  const refused = async (id: string, code: string) => {
    await join(id, who, code).expect(403, invalid);
    await preview(id, who, code).expect(403, invalid);
  };
  for (const code of [replaced, foreign, 'unknown', '']) await refused(group.id, code);
  await refused(crypto.randomUUID(), current);
  await db.query("UPDATE study_groups SET invite_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [group.id]);
  await refused(group.id, current);
  expect((await api.get(gurl(group.id)).set(owner.auth).expect(200)).body.group.inviteLink).toBeNull();
  const fresh = await linkFor(group.id, owner);
  for (let i = 0; i < 2; i++) await api.delete(gurl(group.id, '/invite-link')).set(owner.auth).expect(200, { ok: true });
  await refused(group.id, fresh);
  await join(group.id, who).expect(404, notFound);
  expect(Object.keys(await roster(group.id))).toEqual([owner.user.id]);
});

test('invitation by username: exact, or the only one when case is ignored', async () => {
  const owner = await register(), group = await createGroup(owner);
  const who = await register(), twin = await register(), upper = await register();
  const name = 'Ann' + crypto.randomUUID().slice(0, 8);
  const rename = (account: Account, to: string) =>
    db.query('UPDATE user_profiles SET username=$2 WHERE user_id=$1', [account.user.id, to]);
  await rename(who, name);
  const noUser = error('User not found.', 'USER_NOT_FOUND');
  await invite(group.id, owner, 'nobody' + name).expect(404, noUser);
  await invite(group.id, owner, name.toUpperCase()).expect(201, { ok: true });
  await invite(group.id, owner, name).expect(200, { ok: true });
  await rename(twin, name.toLowerCase());
  await rename(upper, name.toUpperCase() + 'x');
  await invite(group.id, owner, 'aNN' + name.slice(3)).expect(404, noUser);
  await invite(group.id, owner, name.toLowerCase()).expect(201);
  expect((await state(group.id)).invitations.map(row => row.user_id).sort()).toEqual([who.user.id, twin.user.id].sort());
  await invite(group.id, owner, owner.credentials.username)
    .expect(409, error('This user is already a member.', 'ALREADY_MEMBER'));
  for (const bad of ['', 'x'.repeat(51), 'a\0']) await invite(group.id, owner, bad).expect(400);
});

test('a new invitation writes one group.invited event', async () => {
  const owner = await register(), who = await register(), group = await createGroup(owner);
  const events = async () => (await db.query(
    "SELECT payload FROM domain_events WHERE type='group.invited' AND user_id=$1", [who.user.id])).rows;
  await invite(group.id, owner, who.credentials.username).expect(201);
  await invite(group.id, owner, who.credentials.username).expect(200);
  expect(await events()).toEqual([{ payload: { groupId: group.id } }]);
});

test('invitation: join without a code, decline, take back, repeated', async () => {
  const owner = await register(), who = await register(), group = await createGroup(owner);
  const mod = await addMember(group.id, owner, 'moderator');
  const path = gurl(group.id, '/invitations/' + who.user.id);
  await invite(group.id, mod, who.credentials.username).expect(201);
  // Declining, twice.
  for (let i = 0; i < 2; i++) await api.delete(path).set(who.auth).expect(200, { ok: true });
  await join(group.id, who).expect(404, notFound);
  await api.delete(gurl(crypto.randomUUID(), '/invitations/' + who.user.id)).set(who.auth).expect(200, { ok: true });
  // Taking back, by owner and moderator, twice.
  for (const by of [owner, mod]) {
    await invite(group.id, owner, who.credentials.username).expect(201);
    for (let i = 0; i < 2; i++) await api.delete(path).set(by.auth).expect(200, { ok: true });
    await join(group.id, who).expect(404, notFound);
  }
  await invite(group.id, owner, who.credentials.username).expect(201);
  await join(group.id, who, 'bad').expect(200);
  expect((await state(group.id)).invitations).toEqual([]);
  expect((await roster(group.id))[who.user.id]).toBe('member');
});

test('preview for link holders, invited people and members, without member names', async () => {
  const owner = await register(), holder = await register(), invited = await register(), group = await createGroup(owner);
  const member = await addMember(group.id, owner);
  const code = await linkFor(group.id, owner);
  await invite(group.id, owner, invited.credentials.username).expect(201);
  const body = (isMember: boolean) => ({ ok: true, isMember, isFull: false, group: { id: group.id, name: 'Graph club',
    icon: 'book', color: 'blue', memberCount: 2, ownerName: owner.user.displayName } });
  await preview(group.id, holder, code).expect(200, body(false));
  await preview(group.id, invited).expect(200, body(false));
  for (const who of [owner, member]) await preview(group.id, who).expect(200, body(true));
  await preview(group.id, holder).expect(404, notFound);
  const text = (await preview(group.id, holder, code).expect(200)).text;
  for (const secret of [member.user.id, member.user.username, owner.user.id, owner.user.username, code])
    expect(text.includes(secret)).toBe(false);
});

async function fill(id: string, count: number) {
  const people = await Promise.all(Array.from({ length: count }, () => register()));
  for (const who of people)
    await db.query('INSERT INTO group_members(group_id,user_id) VALUES($1,$2)', [id, who.user.id]);
}
test('twelve members at most', async () => {
  const owner = await register(), who = await register(), invited = await register(), group = await createGroup(owner);
  const code = await linkFor(group.id, owner);
  await invite(group.id, owner, invited.credentials.username).expect(201);
  await fill(group.id, 11);
  await join(group.id, who, code).expect(409, full);
  await join(group.id, invited).expect(409, full);
  expect((await preview(group.id, who, code).expect(200)).body).toMatchObject({ isFull: true, group: { memberCount: 12 } });
  await invite(group.id, owner, who.credentials.username).expect(409, full);
  // Inviting again is still 200.
  await invite(group.id, owner, invited.credentials.username).expect(200);
});

async function lockWaiters(count: number) {
  for (let i = 0; i < 2000; i++) {
    const { rows } = await db.query(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'");
    if (rows[0].n >= count) return;
    await new Promise(setImmediate);
  }
  throw Error('Nothing waits for the lock');
}
/** Runs the requests against a locked group row, so that all of them are under way at once. */
async function atOnce<T>(groupId: string, requests: PromiseLike<T>[]) {
  const holder = await db.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM study_groups WHERE id=$1 FOR NO KEY UPDATE', [groupId]);
    const results = Promise.all(requests.map(async request => request));
    await lockWaiters(requests.length);
    await holder.query('COMMIT');
    return await results;
  } finally {
    holder.release();
  }
}
test('two joins at once for the last place: one member, one GROUP_FULL', async () => {
  const owner = await register(), group = await createGroup(owner);
  const code = await linkFor(group.id, owner);
  await fill(group.id, 10);
  const two = [await register(), await register()];
  const results = await atOnce(group.id, two.map(who => join(group.id, who, code)));
  expect(results.map(res => res.status).sort()).toEqual([200, 409]);
  expect(results.find(res => res.status === 409)!.body).toEqual(full);
  expect(Object.keys(await roster(group.id))).toHaveLength(12);
});

test('a join that waited for a removal cannot use the withdrawn link', async () => {
  const owner = await register(), who = await register(), group = await createGroup(owner);
  const member = await addMember(group.id, owner);
  const code = await linkFor(group.id, owner);
  const holder = await db.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM study_groups WHERE id=$1 FOR NO KEY UPDATE', [group.id]);
    const removal = api.delete(gurl(group.id, '/members/' + member.user.id)).set(owner.auth).then(res => res);
    await lockWaiters(1);
    const late = join(group.id, who, code).then(res => res);
    await lockWaiters(2);
    await holder.query('COMMIT');
    expect((await removal).status).toBe(200);
    expect((await late).body).toEqual(invalid);
  } finally {
    holder.release();
  }
});

test('the owner and the last other member leave at once: the group keeps an owner or is gone', async () => {
  const owner = await register(), group = await createGroup(owner);
  const member = await addMember(group.id, owner);
  const results = await atOnce(group.id, [owner, member].map(who => api.post(gurl(group.id, '/leave')).set(who.auth)));
  const left = await state(group.id);
  if (left.group.length) expect(await roster(group.id)).toEqual({ [owner.user.id]: 'owner' });
  else expect(results.map(res => res.status)).toEqual([200, 200]);
});

test('a hand-over and the leaving of the new owner at once keep an owner who is a member', async () => {
  const owner = await register(), group = await createGroup(owner);
  const next = await addMember(group.id, owner);
  await atOnce(group.id, [
    api.put(gurl(group.id, '/owner')).set(owner.auth).send({ userId: next.user.id }),
    api.post(gurl(group.id, '/leave')).set(next.auth),
  ]);
  const members = await roster(group.id);
  expect(Object.values(members)).toContain('owner');
});

test('at most 20 invitations per 10 minutes per person who invites', async () => {
  const owner = await register(), who = await register(), group = await createGroup(owner);
  const mod = await addMember(group.id, owner, 'moderator');
  await invite(group.id, owner, who.credentials.username).expect(201);
  for (let i = 0; i < 19; i++) await invite(group.id, owner, who.credentials.username).expect(200);
  await invite(group.id, owner, who.credentials.username)
    .expect(429, error('Too many requests. Try again later.', 'RATE_LIMITED'));
  await invite(group.id, mod, who.credentials.username).expect(200);
});
