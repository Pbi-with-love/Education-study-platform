import { expect, test } from 'vitest';
import { db } from '../../helpers/fixtures.ts';
import { createSessionRepository } from '../../../src/modules/sessions/repositories/repository.ts';

const from=new Date('2026-03-02T00:00:00Z'),to=new Date('2026-03-09T00:00:00Z');
const at=(seconds:number)=>new Date(+from+seconds*1000);
async function scenario(){
  const userId=crypto.randomUUID();
  await db.query('INSERT INTO users(id,email) VALUES($1,$2)',[userId,userId+'@test.invalid']);
  const read=(since=-86400)=>createSessionRepository(db).completedFocus([{userId,since:at(since).toISOString()}],from,to);
  const total=(seconds:number,day='2026-03-02')=>[{userId,day,seconds}];
  async function cycle(start:number,end:number,kind='public',running=false,status='completed',type='focus'){
    const group=kind==='group'||kind==='deleted' ? crypto.randomUUID():null;
    if(group) await db.query(`INSERT INTO study_groups(id,name,icon,color,time_zone,owner_user_id)
      VALUES($1,'Club','book','blue','UTC',$2)`,[group,userId]);
    const room=crypto.randomUUID(),session=crypto.randomUUID(),id=crypto.randomUUID();
    await db.query(`INSERT INTO study_rooms(id,title,slug,visibility,status,group_id)
      VALUES($1,'Focus',$2,$3,$4,$5)`,[room,room,group?'private':kind==='archived'?'public':kind,
      ['archived','deleted'].includes(kind)?'archived':'active',group]);
    await db.query('INSERT INTO room_sessions(id,room_id,started_at,ended_at) VALUES($1,$2,$3,$4)',
      [session,room,at(start-10),running?null:at(end)]);
    await db.query(`INSERT INTO session_participants(session_id,user_id,joined_at,last_seen_at,left_at)
      VALUES($1,$2,$3,$4,$4)`,[session,userId,at(start),at(end)]);
    await db.query(`INSERT INTO pomodoro_cycles(id,room_id,session_id,cycle_type,duration_minutes,started_at,ended_at,sync_status)
      VALUES($1,$2,$3,$4,25,$5,$6,$7)`,[id,room,session,type,at(start-10),at(end),status]);
    await db.query('INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) VALUES($1,$2,$3)',[id,at(start-10),at(end)]);
    if(kind==='deleted') await db.query('DELETE FROM study_groups WHERE id=$1',[group]);
    return id;
  }
  return {cycle,read,total};
}

test.each(['public','unlisted','private','group','archived','deleted'])('%s counts exact connected seconds',async kind=>{
  const {cycle,read,total}=await scenario();
  await cycle(30,151,kind);
  expect(await read()).toEqual(total(121));
});
test.each(['public','private'])('running %s contributes nothing',async kind=>{
  const {cycle,read}=await scenario();
  await cycle(30,151,kind,true);
  expect(await read()).toEqual([]);
});
test('completed minus pause, cancelled and break excluded',async()=>{
  const {cycle,read,total}=await scenario();
  const id=await cycle(30,300);
  await db.query('UPDATE pomodoro_segments SET ended_at=$2 WHERE cycle_id=$1',[id,at(100)]);
  await db.query('INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) VALUES($1,$2,$3)',[id,at(160),at(300)]);
  await cycle(400,500,'public',false,'cancelled');
  await cycle(600,700,'public',false,'completed','short_break');
  expect(await read()).toEqual(total(210));
});
test('public and private overlap once, even across midnight',async()=>{
  const {cycle,read,total}=await scenario();
  await cycle(86200,86350);
  await cycle(86300,86500,'private');
  expect(await read()).toEqual([...total(150),...total(150,'2026-03-03')]);
});
test('exclude entire stays begun before or at consent',async()=>{
  const {cycle,read,total}=await scenario();
  await cycle(30,300);
  expect(await read(60)).toEqual([]);
  expect(await read(30)).toEqual([]);
  expect(await read(29)).toEqual(total(270));
});
test('cycle end determines UTC week and day, inclusive start and exclusive end',async()=>{
  const {cycle,read,total}=await scenario();
  await cycle(-200,-100);
  await cycle(-90,0);
  await cycle(604600,604699);
  await cycle(604700,604800);
  expect(await read()).toEqual([...total(90),...total(99,'2026-03-08')]);
});
