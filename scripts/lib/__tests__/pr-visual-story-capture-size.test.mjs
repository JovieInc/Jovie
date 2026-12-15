import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compare, measure } from '../../company-guards/size.mjs';

/**
 * Company Guards enforces the 500-line cap, but its CI step only ratchets files
 * already in the baseline — so a *new* unbaselined file over the cap can reach
 * `main` and then reject every later push that carries it. That is how
 * `pr-visual-story-capture.mjs` landed at 502 lines and blocked unrelated
 * branches on 2026-12-10. Keep the capture lane inside the cap in CI, not only
 * in the local pre-push hook.
 */
const CAPTURE_LANE = '.github/scripts';
const CAPTURE_FILE = /^pr-visual-.*\.mjs$/;

const BASELINE = JSON.parse(
  readFileSync('scripts/company-guards/size-baseline.json', 'utf8')
);

describe('story capture lane stays inside the company size cap', () => {
  it('keeps every capture module at or under the size-500 limit', () => {
    const files = readdirSync(CAPTURE_LANE)
      .filter(name => CAPTURE_FILE.test(name))
      .map(name => `${CAPTURE_LANE}/${name}`);
    const oversized = measure(files, path => readFileSync(path, 'utf8'));

    expect(compare(oversized, BASELINE)).toEqual([]);
  });

  it('keeps the capture table in its own module so the runner cannot grow into it', () => {
    const runner = readFileSync(
      `${CAPTURE_LANE}/pr-visual-story-capture.mjs`,
      'utf8'
    );
    // The table lives beside the runner; inlining it again pushes the runner
    // past the cap the moment an order adds states.
    expect(runner).toContain("from './pr-visual-story-capture-data.mjs'");
    expect(runner).not.toContain("'admin/CapabilityEvidenceMatrix.tsx'");
  });
});
