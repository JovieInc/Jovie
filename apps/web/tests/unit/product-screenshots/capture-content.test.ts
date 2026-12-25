import { describe, expect, it } from 'vitest';
import { SCREENSHOT_SCENARIOS } from '@/lib/screenshots/registry';
import {
  findCutContent,
  isInsideCapture,
  MUST_SHOW_SELECTORS,
} from '../../product-screenshots/capture-content';

const box = (
  label: string,
  y: number,
  height: number,
  x = 32,
  width = 326
) => ({
  label,
  x,
  y,
  width,
  height,
});

describe('capture content', () => {
  it('catches the template crop that ended inside the cover', () => {
    const cover = box('image "First Light artwork"', 353, 326);
    const title = box('text "First Light"', 723, 32);
    const short = { x: 0, y: 0, width: 390, height: 632 };
    const screen = { ...short, height: 844 };

    expect(findCutContent([cover, title], short)).toEqual([
      'image "First Light artwork" (bottom)',
    ]);
    expect(isInsideCapture(title, short)).toBe(false);
    expect(findCutContent([cover, title], screen)).toEqual([]);
    expect(isInsideCapture(title, screen)).toBe(true);
  });

  it('names each cut side and allows a few pixels of overhang', () => {
    const clip = { x: 100, y: 100, width: 200, height: 200 };
    expect(
      findCutContent(
        [
          box('left', 150, 20, 90, 50),
          box('top right', 90, 50, 280, 50),
          box('overhang', 98, 20, 97, 50),
          box('elsewhere', 400, 20),
        ],
        clip
      )
    ).toEqual(['left (left)', 'top right (top, right)']);
  });

  it('treats a missing title as outside the picture', () => {
    expect(isInsideCapture(null, { x: 0, y: 0, width: 1, height: 1 })).toBe(
      false
    );
  });

  it('only names scenarios that exist', () => {
    const ids = SCREENSHOT_SCENARIOS.map(({ id }) => id);
    expect(ids).toEqual(
      expect.arrayContaining(Object.keys(MUST_SHOW_SELECTORS))
    );
  });
});
