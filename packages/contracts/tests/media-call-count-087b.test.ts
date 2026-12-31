import { expect, expectTypeOf, test } from 'vitest';
import { clientEventSchemas, type ServerToClientEvents } from '../src/index.ts';

test('media:call-count is a server-only aggregate with a nullable epoch', () => {
  expectTypeOf<Parameters<ServerToClientEvents['media:call-count']>>().toEqualTypeOf<[{
    roomId: string;
    sessionId: string;
    mediaEpoch: number | null;
    revision: number;
    count: number;
  }]>();
  expect(clientEventSchemas).not.toHaveProperty('media:call-count');
});
