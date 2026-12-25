import { errorText, type ErrorTexts } from '../../lib/errors';

// The general texts speak of a room; these speak of a group.
const GROUP_TEXTS: ErrorTexts = {
  NOT_MODERATOR: 'Only the owner or a moderator can do this.',
  INVALID_TARGET: "You can't do this to this person.",
  MEMBER_NOT_FOUND: 'This person is no longer in the group.',
  INVITE_INVALID:
    "This invite link no longer works. Ask the group's owner or a moderator for a new one.",
  USER_NOT_FOUND: 'There is no user with this username.',
};

export function groupErrorText(error: unknown): string {
  return errorText(error, GROUP_TEXTS);
}

export const GROUP_REPORT_PRIVACY_TEXT =
  'The owner and moderators of this group and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves.';

export function invitationErrorText(error: unknown): string {
  return errorText(error, {
    ...GROUP_TEXTS,
    RATE_LIMITED: 'You sent many invitations. Wait 10 minutes and try again.',
  });
}

export function groupChatErrorText(error: unknown): string {
  return errorText(error, {
    ...GROUP_TEXTS,
    RATE_LIMITED: 'You are writing very fast. Wait a few seconds.',
    MESSAGE_NOT_FOUND: 'This message has been deleted.',
  });
}
