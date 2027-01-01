import { expect, test } from 'vitest';
import * as contracts from '../src/index.ts';

const id = 'a089d93c-36b8-4136-9aa4-2c2d0c382c6b';
const item = { id, text: 'Read chapter 2', done: false };
const empty = { version: 0, items: [], currentId: null };
const plan = { version: 2, items: [item], currentId: id };

test('exports strict study plan and response schemas', () => {
  expect(contracts.studyPlanSchema).toBeDefined();
  expect(contracts.studyPlanResponseSchema).toBeDefined();
  expect(contracts.studyPlanSchema.parse(empty)).toEqual(empty);
  expect(contracts.studyPlanSchema.parse({ ...plan, items: [{ ...item, text: '  Read chapter 2  ' }] })).toEqual(plan);
  expect(contracts.studyPlanResponseSchema.parse({ ok: true, plan })).toEqual({ ok: true, plan });
  for (const response of [{ ok: false, plan }, { ok: true, plan, extra: true }, { ok: true, plan: { ...plan, ownerId: id } }]) {
    expect(contracts.studyPlanResponseSchema.safeParse(response).success).toBe(false);
  }
});

test('allows inclusive item, UTF-16 text and safe integer bounds', () => {
  expect(contracts.studyPlanSchema).toBeDefined();
  const items = Array.from({ length: 30 }, () => ({ ...item, id: crypto.randomUUID(), text: '🎯'.repeat(80) }));
  const maximum = { version: Number.MAX_SAFE_INTEGER, items, currentId: items[29].id };
  expect(contracts.studyPlanSchema.parse(maximum)).toEqual(maximum);
});

test('rejects invalid versions, item ids, text, completion, references and extra fields', () => {
  expect(contracts.studyPlanSchema).toBeDefined();
  const invalid = [
    { ...plan, ownerId: id }, { ...plan, updatedAt: '2026-01-01' }, { items: [], currentId: null },
    ...[-1, 0.5, '2', Number.MAX_SAFE_INTEGER + 1].map(version => ({ ...plan, version })),
    { ...plan, items: [item, item] },
    { ...empty, items: Array.from({ length: 31 }, () => ({ ...item, id: crypto.randomUUID() })) },
    { ...plan, currentId: '4ab559ac-b3f0-404a-8c14-f201ad5a6252' },
    { ...plan, items: [{ ...item, done: true }] },
    ...[
      { id: id.toUpperCase() }, { id: id.replace('-4136-', '-5136-') }, { id: 'plain-id' },
      { text: '' }, { text: '    ' }, { text: '🎯'.repeat(80) + 'x' }, { text: 'a\nb' },
      { text: 'a\u2028b' }, { text: 'a\u2029b' }, { text: '\tRead' }, { text: 'a\u0000b' },
      { text: 'a\u0085b' }, { done: 'false' }, { position: 0 },
    ].map(fields => ({ ...empty, items: [{ ...item, ...fields }] })),
  ];
  for (const value of invalid) {
    expect(contracts.studyPlanSchema.safeParse(value).success, JSON.stringify(value)).toBe(false);
  }
});
