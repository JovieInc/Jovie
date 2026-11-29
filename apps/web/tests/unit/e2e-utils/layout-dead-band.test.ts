import { describe, expect, it } from 'vitest';
import {
  APP_VIEW_DEAD_BAND_LIMIT_PX,
  findDeadBands,
  type VerticalSpan,
} from '../../e2e/utils/layout-dead-band';

/**
 * Eval cases for the dead-band detector. Each real escape becomes a case
 * here, measured from the view that shipped it, so the detector can only
 * be changed in ways that still catch every past failure.
 */
interface DeadBandCase {
  readonly name: string;
  readonly frame: VerticalSpan;
  readonly spans: readonly VerticalSpan[];
  readonly expectBand: boolean;
}

// Releases view at 1440x900: matrix starts under the 48px toolbar, rows are
// 40px tall with their title text 12px into the row.
const rowText = (index: number, firstRowTop: number): VerticalSpan => ({
  top: firstRowTop + index * 41 + 12,
  bottom: firstRowTop + index * 41 + 28,
});

const CASES: readonly DeadBandCase[] = [
  {
    // 2026-11-29: the hidden import banner kept its slot (12px margin, 60px
    // min height) open for every artist, so the rows started 78px down.
    name: 'releases view with the reserved import slot (escape, 2026-11-29)',
    frame: { top: 48, bottom: 900 },
    spans: [0, 1, 2].map(i => rowText(i, 48 + 78)),
    expectBand: true,
  },
  {
    name: 'releases view with the slot collapsed',
    frame: { top: 48, bottom: 900 },
    spans: [0, 1, 2].map(i => rowText(i, 48 + 6)),
    expectBand: false,
  },
  {
    name: 'releases view while importing (banner, then rows)',
    frame: { top: 48, bottom: 900 },
    spans: [
      { top: 60, bottom: 112 },
      ...[0, 1, 2].map(i => rowText(i, 112 + 6)),
    ],
    expectBand: false,
  },
  {
    name: 'an empty strip between two groups of rows',
    frame: { top: 0, bottom: 900 },
    spans: [
      { top: 10, bottom: 30 },
      { top: 120, bottom: 140 },
    ],
    expectBand: true,
  },
  {
    name: 'a short list leaves space below its last row',
    frame: { top: 0, bottom: 900 },
    spans: [{ top: 10, bottom: 30 }],
    expectBand: false,
  },
];

describe('findDeadBands', () => {
  it.each(CASES)('$name', testCase => {
    const bands = findDeadBands(
      testCase.spans,
      testCase.frame,
      APP_VIEW_DEAD_BAND_LIMIT_PX
    );
    expect(bands.length > 0).toBe(testCase.expectBand);
  });

  it('reports where the leading band sits and how tall it is', () => {
    const [band] = findDeadBands(
      [{ top: 150, bottom: 170 }],
      { top: 48, bottom: 900 },
      32
    );
    expect(band).toEqual({ from: 48, to: 150, size: 102, kind: 'leading' });
  });

  it('treats overlapping content as one span', () => {
    expect(
      findDeadBands(
        [
          { top: 10, bottom: 200 },
          { top: 20, bottom: 40 },
          { top: 210, bottom: 230 },
        ],
        { top: 0, bottom: 900 },
        32
      )
    ).toEqual([]);
  });

  it('ignores content outside the frame and finds nothing in an empty view', () => {
    expect(
      findDeadBands([{ top: -50, bottom: -10 }], { top: 0, bottom: 900 }, 32)
    ).toEqual([]);
    expect(findDeadBands([], { top: 0, bottom: 900 }, 32)).toEqual([]);
  });
});
