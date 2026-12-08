import { afterAll, afterEach, expect } from 'vitest';
import { installNetworkDeny } from './test-network-deny.mjs';
import ratchet from './test-network-deny.ratchet.json' with { type: 'json' };

const blocked = [];
const file = (expect.getState().testPath ?? 'unknown test')
  .replaceAll('\\', '/')
  .replace(/^.*\/(?=(?:apps|packages)\/)/u, '');
let total = 0;
const ceiling = ratchet.entries[file] ?? 0;
const restore = installNetworkDeny({
  file,
  onBlocked: error => {
    total++;
    blocked.push(error);
  },
});
// Grandfather only caught-error counts, never I/O; new swallowed attempts fail.
afterEach(() => {
  const errors = blocked.splice(0);
  if (errors.length && total > ceiling)
    throw new AggregateError(
      errors,
      errors.map(error => error.message).join('\n')
    );
});
afterAll(() => {
  restore();
  if (total || ceiling)
    console.log(
      'test-network-deny-observation: ' +
        JSON.stringify({ file, blocked: total })
    );
});
