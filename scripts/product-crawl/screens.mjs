// Signed-in screenshots (COV-01). Viewport only, taken after the numbers are
// read so they never move them, once per load (rechecks reuse the file).
// Email-like text and contact inputs are masked: the test account's own
// address is a secret of the sign-in step. index.json lists every shot and is
// written even with none, so the guarded upload always finds the folder.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { JUDGED_ROUTE } from './redirect-aliases.mjs';

export const SCREENS = 'screens';
const EMAIL_TEXT = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const CONTACT_INPUTS =
  'input[type=email], input[type=tel], input[type=password]';

export const shotName = (viewport, target) => {
  const slug = target
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  const hash = createHash('sha256').update(target).digest('hex').slice(0, 6);
  return `${SCREENS}/${viewport}-${slug || 'root'}-${hash}.png`;
};

export function createScreens(out) {
  const shots = new Map();
  /** Photographs a signed-in /app or /hud load and names the file on its row. */
  async function capture(page, row) {
    if (row.identity !== 'signed-in' || !JUDGED_ROUTE.test(row.route)) return;
    const file = shotName(row.viewport, row.url);
    if (shots.has(file)) {
      if (shots.get(file)) row.screenshot = file;
      return;
    }
    shots.set(file, null);
    try {
      await mkdir(join(out, SCREENS), { recursive: true });
      await page.screenshot({
        path: join(out, file),
        timeout: 5000,
        animations: 'disabled',
        mask: [page.getByText(EMAIL_TEXT), page.locator(CONTACT_INPUTS)],
      });
    } catch {
      shots.delete(file); // a failed picture never fails the load
      return;
    }
    const { route, url, finalUrl, viewport } = row;
    shots.set(file, { route, url, finalUrl, viewport, file });
    row.screenshot = file;
  }
  async function writeIndex(meta) {
    await mkdir(join(out, SCREENS), { recursive: true });
    const shotList = [...shots.values()].filter(Boolean);
    const index = { schema: 'product-crawl-screens/v1', ...meta };
    await writeFile(
      join(out, SCREENS, 'index.json'),
      JSON.stringify({ ...index, shots: shotList }, null, 1)
    );
  }
  return { capture, writeIndex };
}
