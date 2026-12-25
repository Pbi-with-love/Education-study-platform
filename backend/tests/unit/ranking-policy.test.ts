import { expect, test } from 'vitest';
import { rank, rankedMinutes } from '../../src/modules/social/policies/policy.ts';

test.each<[string, number[], number, number[]]>([
  ['none',[],0,[]],
  ['one',[5],0,[]],
  ['two',[8,4],1,[1]],
  ['three',[8,4,2],1,[1,2]],
  ['four',[9,8,7,6],2,[1,2,3]],
  ['six',[9,8,7,6,5,4],3,[1,2,3]],
  ['first tie',[8,8,7,6],1,[1,1,3]],
  ['third tie',[9,8,7,7,6],3,[1,2,3,3]],
  ['last tie',[9,7,7],1,[1]],
  ['equal',[7,7,7],2,[1,1,1]],
  ['zero excluded',[7,0],1,[]],
  ['zero reader',[7,6,0],2,[1]],
])('%s',(_,scores,index,places)=>{
  const rows=scores.map((minutes,i)=>({minutes,person:{userId:String(i),username:String(i),
    displayName:String(9-i),avatarUrl:null}}));
  const expected=places.map((place,i)=>({...rows[i],place,isMe:i===index}))
    .sort((a,b)=>a.place-b.place || a.person.displayName.localeCompare(b.person.displayName));
  expect(rank(String(index),rows.reverse())).toEqual({
    me:{minutes:scores[index]??0,place:places[index]??null},top:expected});
});

test('cap per UTC day and round only after summing',()=>{
  expect(rankedMinutes([{userId:'a',seconds:15000},{userId:'a',seconds:90},
    {userId:'b',seconds:29},{userId:'b',seconds:29}])).toEqual(new Map([['a',242],['b',1]]));
});
