// @queue-drift-baseline {"baseline":"apps/web/tests/unit/design-system/design-system-compile.baseline.json","semantic":"unreviewed"}
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  evaluateCompileTimeRatchet,
  extractPrimitiveOpenTags,
} from '../../../../../scripts/design-system-compile-ratchet.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BASELINE_PATH = join(__dirname, 'design-system-compile.baseline.json');

describe('design-system compile-time ratchet (JOV-18482)', () => {
  it('extractPrimitiveOpenTags ignores > inside JSX expression braces', () => {
    const source = `<Button className={count > 0 ? 'a' : 'b'} variant="primary">`;
    const tags = extractPrimitiveOpenTags(source);
    expect(tags).toHaveLength(1);
    expect(tags[0]?.snippet).toBe(
      `<Button className={count > 0 ? 'a' : 'b'} variant="primary">`
    );
  });

  it('matches the committed baseline count and blocks new violations', () => {
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      count: number;
    };
    const result = evaluateCompileTimeRatchet({ baselinePath: BASELINE_PATH });
    expect(
      result.count,
      `design-system-compile baseline is ${baseline.count} but scan found ${result.count}. Update design-system-compile.baseline.json only when shrinking debt in the same PR.`
    ).toBeLessThanOrEqual(baseline.count);
    expect(result.newViolations).toEqual([]);
  });
});
