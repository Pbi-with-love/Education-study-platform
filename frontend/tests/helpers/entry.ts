import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

export const PREVIEW_MARKER = 'You see the chat only after joining.';

/** On the preview screen: wait for it, then enter visibly or as a viewer. */
export async function enterThroughPreview(user: UserEvent, { silent = false } = {}) {
  await screen.findByText(PREVIEW_MARKER);
  await user.click(screen.getByRole('button', { name: silent ? 'Watch silently' : 'Join room' }));
}

/** From the lobby: "Join room" opens the preview screen, which enters. */
export async function joinFromLobby(user: UserEvent, options: { silent?: boolean } = {}) {
  await user.click(await screen.findByRole('button', { name: /^Join room$/i }));
  await enterThroughPreview(user, options);
}
