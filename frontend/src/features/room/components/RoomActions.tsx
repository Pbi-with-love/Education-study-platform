import React from 'react';
import { Ellipsis, Shield, UserPlus } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu';

interface RoomActionsProps {
  isPrivate: boolean;
  isStaff: boolean;
  onOpenInvite: () => void;
  onOpenManage: () => void;
}

export const RoomActions: React.FC<RoomActionsProps> = ({
  isPrivate,
  isStaff,
  onOpenInvite,
  onOpenManage,
}) => {
  if (!isStaff && isPrivate) {
    return null;
  }

  if (!isStaff) {
    return (
      <Button
        type="button"
        variant="secondary"
        aria-label="Invite"
        title="Invite"
        onClick={onOpenInvite}
        className="px-3 xl:px-4"
      >
        <UserPlus size={18} aria-hidden="true" />
        <span className="hidden xl:inline">Invite</span>
      </Button>
    );
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        onClick={onOpenInvite}
        className="hidden xl:inline-flex"
      >
        <UserPlus size={18} aria-hidden="true" />
        <span>Invite</span>
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="icon"
        aria-label="Manage room"
        title="Manage room"
        onClick={onOpenManage}
        className="hidden xl:inline-flex"
      >
        <Shield size={18} aria-hidden="true" />
      </Button>

      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            aria-label="Room menu"
            title="Room menu"
            className="xl:hidden"
          >
            <Ellipsis size={18} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} collisionPadding={16}>
          <DropdownMenuItem onSelect={onOpenInvite}>
            <UserPlus size={16} aria-hidden="true" />
            Invite
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onOpenManage}>
            <Shield size={16} aria-hidden="true" />
            Manage room
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};
