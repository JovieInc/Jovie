import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('dispatch live path consults the Capy credit gate before delegating', () => {
  const source = readFileSync(
    new URL('./dispatch.mts', import.meta.url),
    'utf8'
  );
  assert.match(source, /assessCapyCloudCredits|assessCredits/);
  assert.match(source, /blockDelegation/);
  assert.match(source, /reportCapyCreditStall|reportCreditStall/);
  assert.match(source, /would-skip-credits|skipped-credits/);
});

test('captain watchdog maps credit pause asks to Billing.OutOfCredits', () => {
  const runSource = readFileSync(
    new URL('./captain-watchdog-run.mts', import.meta.url),
    'utf8'
  );
  assert.match(runSource, /creditPauseFailure/);
  assert.match(runSource, /reportCapyCreditStall/);
  const decideSource = readFileSync(
    new URL('./captain-watchdog.mts', import.meta.url),
    'utf8'
  );
  assert.match(decideSource, /gateway_402/);
});
