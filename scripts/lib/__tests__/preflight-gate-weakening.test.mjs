import assert from 'node:assert/strict';
import { test } from 'vitest';
import { augmentGateWeakeningCommand } from '../preflight-gate-weakening.mjs';

test('leaves unrelated guards unchanged', () => {
  assert.equal(
    augmentGateWeakeningCommand('script-contracts', 'node x.mjs', null),
    'node x.mjs'
  );
});

test('appends override flags when gate-change is documented', () => {
  const body = 'gate-change: bounded compounding jump\n';
  const out = augmentGateWeakeningCommand(
    'gate-weakening-detector',
    'node gw.mjs',
    { body, labels: [] }
  );
  assert.match(
    out,
    /node gw\.mjs --body 'gate-change: bounded compounding jump/
  );
  assert.match(out, /--label codeowners-approved$/);
});
