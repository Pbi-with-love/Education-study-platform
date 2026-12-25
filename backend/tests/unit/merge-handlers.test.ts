import { expect, test } from 'vitest';
import { mergeHandlers } from '../../src/main/mergeHandlers.ts';
import type { DomainEvent } from '../../src/platform/events.ts';
import type { Database } from '../../src/platform/db.ts';

const event: DomainEvent = { type: 'x', roomId: null, sessionId: null, userId: null, payload: {} };
const tx = {} as Database;

test('a type in both maps runs both, in order; the others stay', async () => {
  const ran: string[] = [];
  const handler = (name: string) => async (e: DomainEvent) => { await Promise.resolve(); ran.push(name + e.type); };
  const merged = mergeHandlers({ x: handler('a'), only: handler('o') }, { x: handler('b'), other: handler('p') });
  expect(Object.keys(merged).sort()).toEqual(['only', 'other', 'x']);
  await merged.x(event, tx);
  expect(ran).toEqual(['ax', 'bx']);
});
