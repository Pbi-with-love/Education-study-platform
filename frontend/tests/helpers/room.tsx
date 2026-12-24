import React, { useEffect } from 'react';
import { RoomProvider, useRoom } from '../../src/features/room';
import StudyRoomPage from '../../src/pages/StudyRoom';
import type { StudyRoomProps } from '../../src/features/room/types';

const RoomChangeBridge: React.FC<{ onRoomChange?: (roomId: string | null) => void }> = ({
  onRoomChange,
}) => {
  const { room } = useRoom();
  const roomId = room?.id ?? null;

  useEffect(() => {
    onRoomChange?.(roomId);
  }, [onRoomChange, roomId]);

  return null;
};

const StudyRoom: React.FC<StudyRoomProps> = (props) => {
  const { currentUser, onRoomChange, ...rest } = props;

  return (
    <RoomProvider currentUser={currentUser} onSessionLost={() => props.onRequireLogin?.()}>
      {onRoomChange && <RoomChangeBridge onRoomChange={onRoomChange} />}
      <StudyRoomPage currentUser={currentUser} {...rest} />
    </RoomProvider>
  );
};

export default StudyRoom;
