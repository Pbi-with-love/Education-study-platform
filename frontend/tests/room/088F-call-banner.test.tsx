import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RoomCallView } from '../../src/features/room/components/call/RoomCallView';

describe('088F phone call banners', () => {
  it('keeps Play audio out of the scrolling study area, where 3D or Chat would hide it', () => {
    render(
      <RoomCallView
        layout="phone"
        role="member"
        room={{ title: 'Room', onlineCount: 2, maxCapacity: 10 }}
        call={{ status: 'connected', inCallCount: 2, audioPlaybackBlocked: true }}
        media={{ isMicOn: false, isCameraOn: false, isScreenSharing: false }}
        watch={{ count: 0 }}
        participants={[]}
        studyArea={(media) => <section aria-label="Study">{media}</section>}
        callbacks={{}}
      />,
    );

    const study = screen.getByRole('region', { name: 'Study' });
    expect(study).not.toContainElement(screen.getByRole('button', { name: 'Play audio' }));
  });
});
