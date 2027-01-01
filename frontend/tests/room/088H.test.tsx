import type { RoomSeating } from '@nexus/contracts';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { answerJoin, installAppStub, renderAt, ROOM_PATH } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { fixtureSelfLiveParticipant, fixtureUser } from '../helpers/fixtures';
import { DEFAULT_APPEARANCE } from '../../src/features/hall-avatar';

const sockets = createFakeSocketPool();
const firstLoad = vi.hoisted(() => vi.fn());

vi.mock('socket.io-client', () => ({ io: () => sockets.io() }));
vi.mock('../../src/features/room/components/SeatedStage', firstLoad);
vi.mock('../../src/features/room/components/SeatedStage.tsx?retry', () => ({
  SeatedStage: () => <div data-testid="seated-scene" />,
}));
vi.mock('../../src/services/hallService', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/services/hallService')>(),
  getHallSeating: async () => ({ ok: true, tables: [{ roomId: 'room-1', anchorId: 'T1', seats: [] }] }),
}));

it('tries loading the seated stage again only when 3D is pressed after a failed import', async () => {
  firstLoad.mockRejectedValueOnce(new Error('Seated stage chunk unavailable'));
  const stub = installAppStub();
  const user = userEvent.setup();
  try {
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(sockets.room, {
      participants: [fixtureSelfLiveParticipant],
      seating: {
        roomId: 'room-1',
        sessionId: 'session-1',
        seatRevision: 1,
        seats: [{
          userId: fixtureUser.id, seatId: 's01', connected: true,
          look: { catalogVersion: 1, revision: 1, appearance: DEFAULT_APPEARANCE as RoomSeating['seats'][number]['look']['appearance'] },
        }],
      },
    });

    const switchTo3D = () => screen.getByRole('button', { name: 'Switch to 3D view' });
    await user.click(await screen.findByRole('button', { name: 'Switch to 3D view' }));
    expect(await screen.findByText(/Couldn't load the 3D view/)).toBeInTheDocument();
    expect(firstLoad).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('seated-scene')).not.toBeInTheDocument();

    await user.click(switchTo3D());
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(screen.getByTestId('seated-scene')).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load the 3D view/)).not.toBeInTheDocument();
  } finally {
    stub.restore();
  }
});
