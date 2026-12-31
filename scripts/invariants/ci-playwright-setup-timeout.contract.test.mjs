import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateCiPlaywrightSetupTimeout } from './ci-playwright-setup-timeout.mjs';

describe('CI Playwright setup timeout invariant', () => {
  it('matches setup-playwright and merge-queue ci-fast shard guardrails', () => {
    const errors = validateCiPlaywrightSetupTimeout();
    assert.deepEqual(errors, [], errors.length ? errors.join('\n') : undefined);
  });
});
