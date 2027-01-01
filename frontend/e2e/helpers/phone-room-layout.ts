import { expect, type Page } from '@playwright/test';

export async function expectPhoneRoomCallLayout(page: Page) {
  const tiles = page.locator('[data-slot="call-video-tile"]');
  await expect(tiles).toHaveCount(2);

  const tileBoxes = await Promise.all(
    [tiles.nth(0), tiles.nth(1)].map(async (tile) => {
      await expect(tile).toBeVisible();
      await expect(tile).toBeInViewport({ ratio: 1 });
      const box = (await tile.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(160);
      expect(box.height).toBeGreaterThanOrEqual(90);
      return box;
    }),
  );
  const [left, right] = tileBoxes;
  expect(Math.abs(left.y - right.y), 'Both tiles share the same row').toBeLessThanOrEqual(1);
  expect(right.x - (left.x + left.width), 'Gap between phone tiles').toBeGreaterThanOrEqual(8);

  const more = page.getByRole('button', { name: 'More', exact: true });
  const controlRow = more.locator('..');
  const controls = [
    page.getByRole('button', { name: 'Leave room', exact: true }),
    page.getByRole('button', { name: 'Join video', exact: true }),
    page.getByRole('button', { name: 'More people', exact: true }),
    page.getByRole('button', { name: 'Deep focus', exact: true }),
    ...['Mic off', 'Cam off', 'Plan', 'Chat', 'More'].map((name) =>
      controlRow.getByRole('button', { name, exact: true }),
    ),
  ];
  const controlBoxes = await Promise.all(controls.map(async (control) => {
    await expect(control).toBeVisible();
    await expect(control).toBeInViewport({ ratio: 1 });
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    return box;
  }));
  const boxes = [...tileBoxes, ...controlBoxes];
  for (const [index, box] of boxes.entries()) {
    for (const other of boxes.slice(index + 1)) {
      expect(
        box.x + box.width <= other.x || other.x + other.width <= box.x ||
        box.y + box.height <= other.y || other.y + other.height <= box.y,
        'Phone tiles and call controls must not overlap',
      ).toBe(true);
    }
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'Phone room horizontal overflow').toBeLessThanOrEqual(0);
}
