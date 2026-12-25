import React from 'react';
import { ContentMenu as ChatContentMenu } from '../../../chat';
import { useLoggedVisit } from '../../state/RoomProvider';

export const ContentMenu: React.FC<React.ComponentProps<typeof ChatContentMenu>> = (props) => {
  // The server refuses a report from a logged visit.
  return <ChatContentMenu {...props} canReport={!useLoggedVisit()} />;
};
