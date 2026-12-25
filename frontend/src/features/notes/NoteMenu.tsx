import React from 'react';
import type { Note } from '@nexus/contracts';
import { ActionsMenu, type ActionMenuItem } from '../chat';
import { contributorName, noteActions, type NoteActionId } from './rules';

export interface NoteMenuProps {
  note: Note;
  myUserId: string;
  disabled?: boolean;
  onAction: (action: NoteActionId, trigger: HTMLButtonElement | null) => void;
}

export const NoteMenu: React.FC<NoteMenuProps> = ({
  note,
  myUserId,
  disabled = false,
  onAction,
}) => {
  const items: ActionMenuItem[] = noteActions(note, myUserId).map((action) => ({
    id: action.id,
    label: action.label,
    destructive: action.destructive,
    opensDialog: action.opensDialog,
    onSelect: (trigger) => onAction(action.id, trigger),
  }));

  return (
    <ActionsMenu
      label={`Actions for note from ${contributorName(note.contributor)}`}
      items={items}
      disabled={disabled}
    />
  );
};
