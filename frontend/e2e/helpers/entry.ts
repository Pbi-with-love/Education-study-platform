import { expect, type Page } from '@playwright/test';

export const PREVIEW_MARKER = 'You see the chat only after joining.';

/** On the preview screen: wait for it, then enter visibly or as a viewer. */
export async function enterThroughPreview(page: Page, { silent = false } = {}) {
  await expect(page.getByText(PREVIEW_MARKER)).toBeVisible();
  await page
    .getByRole('button', { name: silent ? 'Watch silently' : 'Join room', exact: true })
    .click();
}

/** From the lobby: "Join room" opens the preview screen, which enters. */
export async function joinFromLobby(page: Page, options: { silent?: boolean } = {}) {
  await page.getByRole('button', { name: 'Join room', exact: true }).click();
  await enterThroughPreview(page, options);
}

export function leaveRoomButton(page: Page) {
  return page.getByRole('button', { name: 'Leave room', exact: true });
}

export function roomViews(page: Page) {
  return page.getByRole('navigation', { name: 'Study room views', exact: true });
}

export function roomMoreButton(page: Page) {
  return page.getByRole('button', { name: 'More', exact: true });
}

export async function openManageRoom(page: Page) {
  await roomMoreButton(page).click();
  await page.getByRole('menuitem', { name: 'Manage room', exact: true }).click();
}

export async function expectDevicesOff(page: Page) {
  for (const name of ['Mic off', 'Cam off']) {
    const control = page.getByRole('button', { name, exact: true });
    await expect(control).toBeVisible();
    await expect(control).toHaveAttribute('aria-pressed', 'false');
  }
}
