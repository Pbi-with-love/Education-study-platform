import { test, expect } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { discussion, list, settle } from '../../helpers/notifications.ts';
import { logs } from '../../helpers/boot.ts';

test('scan, swap, stranger parity, silent publication and withdrawal, logs and deletion', async () => {
  const {tabs,accounts,ask,roomId,sessionId} = await discussion(3);
  const [host,asker,alternate,writer] = accounts;
  const stranger = await register();
  const questionId = await ask(tabs[1]);
  await api.post('/api/rooms/'+roomId+'/close').set(host.auth).expect(200);
  // A closed room refuses its report list; reopen it (the session stays ended) so the list can be scanned.
  await db.query("UPDATE study_rooms SET status='active' WHERE id=$1",[roomId]);
  const topicId = (await db.query("INSERT INTO topics(slug,name) VALUES('visible044','Visible044') RETURNING id")).rows[0].id;
  await settle(...tabs);
  for (const t of tabs) t.all.length = 0;
  const offset = logs().length;
  const path = '/api/board/questions', available = '/api/board/publishable';
  const send = () => api.post(path).set(asker.auth).send({questionId,topicId,body:'edited'});
  const q = (await send().expect(201)).body.question;
  expect(q).toMatchObject({author:null,isMine:true,isAnonymous:true});
  await api.delete(path+'/'+q.id).set(asker.auth).expect(200);
  const published = (await send().expect(201)).body.question;
  await settle(...tabs);
  for (const t of tabs) expect(t.all.filter(([name])=>!name.startsWith('presence:'))).toEqual([]);
  const url = path+'/'+published.id;
  const reply = (who=writer) => api.post(url+'/answers').set(who.auth).send({body:'answer'});
  const own = (await reply(asker).expect(201)).body.answer;
  expect(own.author.userId).toBe(asker.user.id);
  const answer = (await reply().expect(201)).body.answer;
  await api.put(url+'/accepted').set(asker.auth).send({answerId:answer.id}).expect(200);
  const report = await api.post('/api/reports').set(writer.auth).send({boardQuestionId:published.id,reason:'x'}).expect(201);
  await settle(...tabs);
  const scan = (data:unknown) => {
    for (const secret of [roomId,sessionId,questionId,asker.user.id,asker.credentials.username,asker.credentials.email])
      expect(JSON.stringify(data)).not.toContain(secret);
  };
  scan([report.body,answer,...tabs.filter(t=>t.who!==asker).map(t=>t.all)]);
  const view = async () => {
    const detail = (await api.get(url).set(stranger.auth).expect(200)).body;
    expect(detail.question).toMatchObject({isAnonymous:true,author:null,isMine:false});
    const self = detail.answers.find((a:{id:string})=>a.id===own.id);
    self.author = null;
    const responses = [detail,(await api.get(path).set(stranger.auth).expect(200)).body,
      (await api.get(available).set(stranger.auth).expect(200)).body,await list(writer),await list(host),
      (await api.get('/api/rooms/'+roomId+'/reports').set(host.auth).expect(200)).body];
    scan(responses);
    return responses;
  };
  const before = await view();
  const change = (userId:string,anon:boolean) => db.query('UPDATE board_questions SET author_user_id=$2,is_anonymous=$3 WHERE id=$1',
    [published.id,userId,anon]);
  await change(alternate.user.id,true);
  expect(await view()).toEqual(before);
  const refused = async () => [
    (await api.delete(url).set(stranger.auth).expect(403)).body,
    (await api.put(url+'/accepted').set(stranger.auth).send({answerId:answer.id}).expect(403)).body,
    (await api.delete('/api/board/answers/'+answer.id).set(stranger.auth).expect(403)).body];
  const errors = await refused();
  scan(errors);
  await change(asker.user.id,false);
  expect(await refused()).toEqual(errors);
  await change(asker.user.id,true);
  const lines = logs().slice(offset).filter(l=>String(l.route).startsWith('/api/board'));
  expect(lines.length).toBeGreaterThan(10);
  for (const line of lines) expect(line).not.toHaveProperty('userId');
  scan(logs().slice(offset).filter(l=>/board|notification/.test(JSON.stringify(l)) && !String(l.route).startsWith('/api/notifications')));
  await api.delete('/api/users/me').set(asker.auth).send({password:'password'}).expect(200);
  expect(await view()).toEqual(before);
});
