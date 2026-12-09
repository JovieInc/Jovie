import assert from 'node:assert/strict';
import {
  UNIT_FLAKY_UPLOAD,
  UNIT_PLAYWRIGHT_BEFORE,
  UNIT_PLAYWRIGHT_DETECT,
  UNIT_WEB,
  WEB_RUNNER_GATE,
} from './source-validation-migration-constants.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Step} Step */

/**
 * Guard-unit lane: optional Playwright warm before browser unit proofs, plus flaky upload observability.
 * @param {Step[]} unitSteps
 * @param {Step | undefined} quarantineStep
 */
export function assertUnitWebPlaywrightAndFlakySteps(
  unitSteps,
  quarantineStep
) {
  const playwrightDetect = unitSteps.find(
    step => step.name === UNIT_PLAYWRIGHT_DETECT
  );
  const playwrightBefore = unitSteps.find(
    step => step.name === UNIT_PLAYWRIGHT_BEFORE
  );
  if (playwrightDetect) {
    assert.equal(playwrightDetect.id, 'unit_playwright_proofs');
    assert.equal(playwrightDetect.if, quarantineStep?.if);
    assert.match(
      String(playwrightDetect.run),
      /shared-certification-web\.test\.ts/
    );
    assert.ok(
      unitSteps.indexOf(playwrightDetect) <
        unitSteps.findIndex(step => step.name === UNIT_WEB),
      'detect Playwright proofs before unit tests'
    );
  }
  if (playwrightBefore) {
    assert.match(
      String(playwrightBefore.uses),
      /^\.\/\.github\/actions\/setup-playwright/
    );
    assert.match(
      String(playwrightBefore.if),
      /steps\.unit_playwright_proofs\.outputs\.needed == 'true'/
    );
    assert.ok(
      unitSteps.indexOf(playwrightBefore) <
        unitSteps.findIndex(step => step.name === UNIT_WEB),
      'warm Playwright before unit browser proofs'
    );
  }

  const flaky = unitSteps.find(step => step.name === UNIT_FLAKY_UPLOAD);
  if (flaky) {
    assert.match(String(flaky.uses), /^actions\/upload-artifact@[a-f0-9]{40}/);
    assert.equal(flaky.with?.path, 'apps/web/test-report.*.flaky.json');
    assert.equal(flaky.with?.['if-no-files-found'], 'ignore');
    assert.match(String(flaky.with?.name), /^unit-flaky-/);
    assert.equal(flaky['continue-on-error'], undefined);
    assert.ok(flaky.if?.includes(WEB_RUNNER_GATE));
    assert.match(String(flaky.if), /steps\.reuse\.outputs\.reuse != 'true'/);
  }
}
