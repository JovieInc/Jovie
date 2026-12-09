import { FLEET_ROOM_CAPTURE_FILES } from './pr-visual-app-fixture-files.mjs';

export const FLEET_ROOM_CAPTURE_ROUTE = '/renders/surfaces/fleet-room';

/** @type {[Set<string>, string]} */
export const FLEET_ROOM_EXACT_CAPTURE_PAIR = [
  FLEET_ROOM_CAPTURE_FILES,
  FLEET_ROOM_CAPTURE_ROUTE,
];

export async function prepareFleetRoomCapture(page, timeout) {
  const fixture = page.getByTestId('fleet-room-render-fixture');
  const grid = fixture.getByRole('table', { name: 'Fleet activity' });
  const firstRow = grid.getByRole('row').nth(1);
  const message = grid.getByTestId('room-row-linear-comment:272f1c92');
  const detail = fixture.getByRole('region', { name: 'Room Detail' });
  await firstRow.waitFor({ state: 'visible', timeout });
  await firstRow.press('ArrowDown', { timeout });
  await message.and(page.locator(':focus')).waitFor({ timeout });
  await page.keyboard.press('Enter');
  await detail.getByRole('link', { name: 'JOV-12296' }).waitFor({ timeout });
  await detail
    .getByRole('button', { name: /Back|Close Detail/ })
    .click({ timeout });
  await message.and(page.locator(':focus')).waitFor({ timeout });
  await page.keyboard.press('Enter');
  await detail
    .getByRole('button', { name: 'Reply', exact: true })
    .click({ timeout });
  await detail
    .getByRole('textbox', { name: 'Message' })
    .fill('Could you share your latest update?', { timeout });
  return { state: 'fleet-room-reply-draft', presentationOnly: true };
}
