import React, { useEffect, useRef } from 'react';
import { BrowserRouter, matchPath, useInRouterContext, useLocation, useNavigate } from 'react-router';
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

// What app/layout.tsx does for the page: the room of the URL, and the lobby after a stay.
const RoutedStudyRoom: React.FC<StudyRoomProps> = (props) => {
  const { room } = useRoom();
  const location = useLocation();
  const navigate = useNavigate();
  const hadRoomRef = useRef(false);
  const urlRoomId = matchPath('/rooms/:roomId', location.pathname)?.params.roomId ?? null;

  useEffect(() => {
    if (room) {
      hadRoomRef.current = true;
    } else if (hadRoomRef.current) {
      hadRoomRef.current = false;
      void navigate('/rooms', { replace: true });
    }
  }, [navigate, room]);

  return (
    <StudyRoomPage urlRoomId={urlRoomId} onBackToRooms={() => void navigate('/rooms')} {...props} />
  );
};

// A test may bring a router of its own.
const MaybeRouter: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  useInRouterContext() ? <>{children}</> : <BrowserRouter>{children}</BrowserRouter>;

const StudyRoom: React.FC<StudyRoomProps> = (props) => {
  const { currentUser, onRoomChange, ...rest } = props;

  return (
    <MaybeRouter>
      <RoomProvider currentUser={currentUser} onSessionLost={() => props.onRequireLogin?.()}>
        {onRoomChange && <RoomChangeBridge onRoomChange={onRoomChange} />}
        <RoutedStudyRoom currentUser={currentUser} {...rest} />
      </RoomProvider>
    </MaybeRouter>
  );
};

export default StudyRoom;
