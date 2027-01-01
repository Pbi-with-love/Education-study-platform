import React from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HallView, type HallViewProps } from '../../src/features/hall-integration/HallView';
import type { HallSceneController } from '../../src/features/hall';
import { useSitDown, type SitDown } from '../../src/features/hall-integration/view/useSitDown';
import type { HallStageProps } from '../../src/features/hall-integration/view';

// Spec 100: HallView hands the room-opening hook to onEnter only when the stage can animate a Sit down.
const seen = vi.hoisted(() => ({ props: null as HallStageProps | null }));
vi.mock('../../src/features/hall-integration/view', () => ({
  HallStage: (props: HallStageProps) => { seen.props = props; return null; },
}));
vi.mock('../../src/features/hall-integration/state', () => ({
  useHallData: () => ({
    listOnly: false, tables: [], friends: { status: 'ready', list: [] },
    prefs: { status: 'ready', look: {} },
    preview: { status: 'idle', roomId: null, data: null }, retry: () => {},
  }),
}));
vi.mock('../../src/features/live', () => ({ useLiveEvent: () => {} }));

afterEach(() => { seen.props = null; });

const session = { roomId: 'r1', roomTitle: 'T', role: 'seated' as const };

function mount(onEnter: HallViewProps['onEnter']) {
  const props = {
    userId: 'u', selfName: 'An', results: [], firstPage: [], roomsStatus: 'ready', errorMessage: '',
    onRefreshRooms: vi.fn(), onOpenRoomPage: vi.fn(), onPreviewed: vi.fn(), onEnter,
  } as unknown as HallViewProps;
  const view = render(<HallView {...props} />);
  return { rerender: (over: Partial<HallViewProps>) => view.rerender(<HallView {...props} {...over} />) };
}

describe('100: entry', () => {
  it('passes a hook that sits the learner at the seat given, and hides the new session meanwhile', async () => {
    let hook: ((seatId?: string) => Promise<void> | undefined) | undefined;
    const onEnter = vi.fn((_r: string, _s: string, _w: boolean, beforeShow?: typeof hook) => {
      hook = beforeShow;
      return new Promise<boolean>(() => {});
    });
    const view = mount(onEnter);
    const sitDown = vi.fn().mockResolvedValue(undefined);
    seen.props!.sitRef!.current = sitDown;
    await act(async () => { seen.props!.onSit('r1'); });
    expect(onEnter).toHaveBeenCalledTimes(1);
    await hook!('s03');
    expect(sitDown).toHaveBeenCalledWith('r1', 's03');
    view.rerender({ currentSession: session });
    expect(seen.props!.currentSession).toBeNull();
    expect(seen.props!.entry).toMatchObject({ status: 'pending', intent: 'sit' });
  });

  it.each([['Watch silently', 'onWatch', true], ['a stage that cannot animate', 'onSit', false]] as const)(
    'passes no hook for %s',
    async (_name, handler, ready) => {
      const onEnter = vi.fn().mockReturnValue(new Promise(() => {}));
      mount(onEnter);
      if (ready) seen.props!.sitRef!.current = vi.fn();
      await act(async () => { if (handler === 'onSit') seen.props!.onSit('r1');
        else seen.props!.onWatch('r1');; });
      expect(onEnter.mock.calls[0]).toHaveLength(3);
    },
  );
});

it('finishes and clears the animation state if starting it throws synchronously', async () => {
  const sitRef = { current: null as SitDown | null };
  const sitDown = vi.fn(() => { throw new Error('Renderer failed'); });
  const controller = { current: { sitDown } as unknown as HallSceneController };
  const tables = { current: [{ roomId: 'r1', anchorId: 'L1' }] as HallStageProps['tables'] };
  const { result } = renderHook(() => useSitDown(sitRef, controller, tables, true));

  await act(async () => { await expect(sitRef.current!('r1', 's01')).resolves.toBeUndefined(); });
  expect(sitDown).toHaveBeenCalledOnce();
  expect(result.current).toBe(false);
  expect(document.documentElement).not.toHaveAttribute('data-hall-sitting');
});
