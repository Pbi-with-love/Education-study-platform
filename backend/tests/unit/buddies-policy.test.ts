import { expect, test } from 'vitest';
import { pickBuddies, stillTrue } from '../../src/modules/social/policies/policy.ts';

const me = { topicIds:['a','b','c'], level:'advanced' as const, days:{morning:5,afternoon:4,evening:3,night:6} };
const candidate = (tie:string) => ({...me,userId:tie,tie});
test('all topic, level and day mixes score exactly the visible reasons',()=>{
  const mixes = [0,1,2,3].flatMap(n=>[true,false].flatMap(same=>[true,false].map(day=>{
    const tie = String(n)+Number(same)+Number(day);
    return {userId:tie,tie,topicIds:[...me.topicIds.slice(0,n),'hidden'],
      level:same?me.level:'beginner' as const,days:{morning:day?3:2},score:n+Number(day)+Number(same)};
  })));
  const expected = mixes.filter(m=>m.topicIds.length>1).sort((a,b)=>b.score-a.score||a.tie.localeCompare(b.tie))
    .map(m=>({userId:m.userId,topicIds:m.topicIds.slice(0,-1),level:m.level===me.level?me.level:null,
      dayPart:m.days.morning===3?'morning':null}));
  expect(pickBuddies(me,mixes,20)).toEqual(expected);
});
test('maximin days then earliest part, both need three',()=>{
  const part=(days:typeof me.days)=>pickBuddies(me,[{...candidate('x'),days}],5)[0].dayPart;
  expect(part({morning:4,afternoon:9,evening:40,night:4})).toBe('morning');
  expect(part({morning:4,afternoon:9,evening:40,night:5})).toBe('night');
  expect(pickBuddies({...me,days:{night:2}},[candidate('x')],5)[0].dayPart).toBeNull();
});
test.each([0,5,6])('cap and hash order with %i ties',n=>{
  const ids = 'fedcba'.slice(0,n).split('');
  expect(pickBuddies(me,ids.map(candidate),5).map(x=>x.userId)).toEqual(ids.sort().slice(0,5));
});
test.each(['me','them'])('stillTrue only shrinks when %s changes',side=>{
  const saved = {...pickBuddies(me,[candidate('x')],5)[0],topicIds:['a','b']};
  const changed = {...me,topicIds:['b','c'],level:null,days:{}};
  const result = stillTrue(saved,side==='me'?changed:me,side==='them'?changed:me);
  expect(result).toEqual({...saved,topicIds:['b'],level:null});
  expect(stillTrue(result!,me,me)).toEqual(result);
  expect(stillTrue(saved,me,{...me,topicIds:['c']})).toBeNull();
});
