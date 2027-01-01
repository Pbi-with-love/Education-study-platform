import assert from 'node:assert/strict';
import { test } from 'vitest';
import { clientEventSchemas } from '../src/socket.ts';

test('media:source accepts precisely the three managed sources and strict grant-bound commands', () => {
  const schema = Reflect.get(clientEventSchemas, 'media:source');
  assert.ok(schema);
  const command = { roomId: crypto.randomUUID(), requestId: crypto.randomUUID(), grantId: crypto.randomUUID(),
    mediaEpoch: 1, source: 'camera', enabled: true };
  for (const source of ['camera', 'microphone', 'screen_share'])
    assert.equal(schema.safeParse({ ...command, source }).success, true);
  for (const invalid of [{ source: 'screen_share_audio' }, { enabled: 1 }, { mediaEpoch: 0 },
    { grantId: 'unknown' }, { requestId: null }, { identity: 'other' }])
    assert.equal(schema.safeParse({ ...command, ...invalid }).success, false);
  for (const event of ['participant:media', 'participant:screen-share', 'webrtc:offer', 'webrtc:answer',
    'webrtc:ice-candidate', 'screen-share:offer', 'screen-share:answer', 'screen-share:ice-candidate'])
    assert.equal(Reflect.has(clientEventSchemas, event), false);
});
