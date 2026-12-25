import { expect, test } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';

import { createGroup, gurl } from '../../helpers/groups.ts';

test('export and profile count group messages', async () => {
  const who = await register(), {id} = await createGroup(who);
  await api.post(gurl(id,'/messages')).set(who.auth).send({body:'hi',clientMessageId:crypto.randomUUID()}).expect(201);
  expect((await api.get(path).set(who.auth)).body.discussion.messages).toMatchObject([{groupId:id,body:'hi'}]);
  expect((await api.get('/api/users/profile').set(who.auth)).body.stats.messagesSent).toBe(1);
});

const path = '/api/users/me/export';
test('export requires authentication and starts with empty lists', async () => {
  await api.get(path).expect(401);
  const me = await register();
  const { body } = await api.get(path).set(me.auth).expect(200);
  expect(body.moderation.suspensions).toEqual([]);
  expect(body.discussion).toMatchObject({ boardQuestions: [], boardAnswers: [], posts: [], postMarks: [] });
  expect(Object.keys(body).sort()).toEqual(['discussion', 'groups', 'identity', 'moderation', 'notifications', 'progress', 'rooms', 'sessions', 'social']);
  expect(body.social).toEqual({sharing:[],following:[],removed:[],suggestions:{since:null,dismissed:[]},ranking:null});
  const { desk, ...progress } = body.progress;
  expect(desk).toEqual({ slots: Array(6).fill(null), isVisible: false, surprisesOn: true, draws: [] });
  for (const lists of [body.discussion, body.groups, body.moderation, progress, body.rooms, body.sessions])
    for (const value of Object.values(lists)) expect(value).toEqual([]);
});

test('attachment includes every own collection and excludes others, hashes, reports and invite secrets', async () => {
  const me = await register(), other = await register();
  const room = await createRoom(me);
  const { id, activeSessionId: session } = room;
  await api.post('/api/rooms/' + id + '/join').set(other.auth).expect(200);
  const { body: { invite } } = await api.post('/api/rooms/' + id + '/invites').set(me.auth).expect(201);
  const uid = me.user.id, foreign = other.user.id;
  const topic = crypto.randomUUID();
  await db.query("INSERT INTO topics(id,name,slug) VALUES($1,'Export',$1::uuid::text)", [topic]);
  const achievement = crypto.randomUUID();
  await db.query("INSERT INTO achievements(id,code,name) VALUES($1,$1::uuid::text,'Export')",[achievement]);
  for (const [user, prefix] of [[uid,'self'],[foreign,'privateOther']]) {
    await db.query('UPDATE user_profiles SET display_name=$2,timezone=\'UTC\' WHERE user_id=$1', [user,prefix]);
    await db.query('INSERT INTO session_goals(session_id,user_id,position,body) VALUES($1,$2,1,$3)', [session,user,prefix+'goal']);
    await db.query('INSERT INTO room_messages(room_id,session_id,sender_user_id,body,deleted_at) VALUES($1,$2,$3,$4,clock_timestamp())', [id,session,user,prefix+'message']);
    await db.query('INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous,deleted_at) VALUES($1,$2,$3,$4,true,clock_timestamp())', [id,session,user,prefix+'question']);
    await db.query('INSERT INTO user_daily_metrics(user_id,metric_date) VALUES($1,current_date) ON CONFLICT DO NOTHING',[user]);
    await db.query('INSERT INTO user_topic_progress(user_id,topic_id) VALUES($1,$2)',[user,topic]);
    await db.query('INSERT INTO user_achievements(user_id,achievement_id) VALUES($1,$2)',[user,achievement]);
    await db.query("INSERT INTO activity_feed(user_id,actor_user_id,activity_type,entity_type,summary) VALUES($1,$1,'session_studied','session',$2)",[user,prefix+'feed']);
    await db.query("INSERT INTO share_links(code,user_id,show_name,badge_codes,study_minutes,created_at) VALUES($1,$2,false,'{}',1,clock_timestamp())",[prefix+'share',user]);
    await db.query("INSERT INTO reports(room_id,reporter_user_id,reported_user_id,target_type,target_id,reason) VALUES($1,$2,$3,'user',$3,$4)",[id,user,user===uid ? foreign : uid,prefix+'reason']);
  }
  await db.query("INSERT INTO message_reactions(message_id,user_id,reaction_code) SELECT id,$1,'like' FROM room_messages WHERE room_id=$2 AND sender_user_id=$3",[uid,id,foreign]);
  await db.query('INSERT INTO question_votes(question_id,user_id) SELECT id,$1 FROM questions WHERE room_id=$2 AND author_user_id=$3',[uid,id,foreign]);
  await db.query("INSERT INTO room_messages(room_id,sender_user_id,body) VALUES($1,$2,'selfnote')",[id,uid]);
  await db.query("INSERT INTO notes(owner_user_id,message_id) SELECT $1,id FROM room_messages WHERE room_id=$2 AND body='selfnote'",[uid,id]);
  await db.query("INSERT INTO posts(author_user_id,title,body,published_at) VALUES($1,'selfpost','b',clock_timestamp())",[uid]);
  await db.query("INSERT INTO post_marks(post_id,user_id,is_counted,created_at) SELECT id,$1,true,clock_timestamp() FROM posts WHERE author_user_id=$1",[uid]);
  const { body, headers, text } = await api.get(path).set(me.auth).expect(200);
  expect(headers['content-disposition']).toBe('attachment; filename="nexus-data.json"');
  expect(headers['cache-control']).toBe('no-store');
  expect(body.identity).toMatchObject({ role: 'user', account: { id: uid, email: me.credentials.email }, profile: expect.any(Object),
    settings: expect.any(Object), onboarding: expect.any(Object), timeZone: 'UTC' });
  for (const [key, names] of Object.entries({ rooms: ['hosted','memberships','reports'], sessions: ['stays','goals'],
    discussion: ['messages','questions','reactions','votes','notes','posts','postMarks'], progress: ['dailyMetrics','topicProgress','achievements','feed','shares'] }))
    for (const name of names) expect(body[key][name].length, name).toBeGreaterThan(0);
  for (const name of ['messages','questions']) expect(body.discussion[name][0].deletedAt).toBeTruthy();
  for (const suffix of ['message','question','goal','reason','feed','share']) expect(text).toContain('self'+suffix);
  const hash = (await db.query('SELECT password_hash FROM users WHERE id=$1',[uid])).rows[0].password_hash;
  for (const secret of [hash, invite.code, foreign, other.credentials.username, other.credentials.email, 'privateOther', me.token])
    expect(text.includes(secret)).toBe(false);
});
