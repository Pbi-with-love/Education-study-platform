import { expect, test, vi } from 'vitest';
import { allowed, fixture, instance, publish, target, tick } from '../../helpers/media/source-fixture.ts';

test.each(['microphone', 'camera', 'screen_share'] as const)(
  'revoking %s stops it for every receiving client and preserves the other sources', async source => {
    const f = await fixture(3, true);
    const recipients = f.tabs.slice(1).map(tab => {
      const record = vi.fn();
      tab.on('media:state', record);
      return record;
    });
    const call = f.calls[0];
    const sources = ['microphone', 'camera', 'screen_share'] as const;
    for (const name of sources) {
      expect(await f.source(0, name)).toMatchObject({ ok: true });
      await publish(name === 'screen_share' ? call.screen! : call, name);
    }
    const visible = (index: number, stopped: boolean) =>
      sources.filter(value => (!stopped || value !== source) && (index < 2 || value !== 'screen_share'));
    async function check(stopped: boolean) {
      await vi.waitFor(() => recipients.forEach((record, index) => {
        const state = record.mock.lastCall?.[0];
        expect(state).toMatchObject({ userId: f.users[0].user.id });
        expect([...state.sources].sort()).toEqual(visible(index, stopped).sort());
      }));
    }
    await check(false);
    expect(await f.source(0, source, false)).toMatchObject({ ok: true, data: { status: 'stopped' } });
    await tick();
    const credential = source === 'screen_share' ? call.screen! : call;
    expect(allowed.get(target(credential).identity)).not.toContain(source);
    expect(instance(credential)?.tracks.some(track => track.source === source)).toBe(false);
    await check(true);
  });
