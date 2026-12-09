import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import {
  CI_PIN_HEAD_PREFIX,
  isCiPinBumpPr,
  pinShaFromCiPinRef,
  readCiRefFromGuardsYaml,
} from '../ci-pin-bump.mjs';

describe('ci-pin bump detection', () => {
  test('matches compounding/ci-pin branch names', () => {
    assert.ok(
      isCiPinBumpPr({
        headRefName: `${CI_PIN_HEAD_PREFIX}819b74e3`,
        title: 'chore(ci): bump company guards pin',
      })
    );
    assert.equal(
      pinShaFromCiPinRef(`${CI_PIN_HEAD_PREFIX}819b74e3`),
      '819b74e3'
    );
  });

  test('reads ci-ref from company-guards.yml header', () => {
    const yaml = `# company-guards.yml@819b74e38b248a1ab1220ea68034bf7e171c7ce6
# ci-ref: 819b74e38b248a1ab1220ea68034bf7e171c7ce6
name: Company Guards`;
    assert.equal(
      readCiRefFromGuardsYaml(yaml),
      '819b74e38b248a1ab1220ea68034bf7e171c7ce6'
    );
  });
});
