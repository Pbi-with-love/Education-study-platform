import React from 'react';
import { Page } from '../components/layout/Page';

export interface GroupProps {
  groupId: string;
  inviteCode?: string;
  myUserId: string;
  currentRoomId?: string;
  onOpenRoom: (slug: string) => void;
  onGone: () => void;
  onCodeUsed: () => void;
}

const Group: React.FC<GroupProps> = () => (
  <Page>
    <p role="status" className="sr-only">
      Loading the group.
    </p>
  </Page>
);

export default Group;
