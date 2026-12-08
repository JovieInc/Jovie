import { afterAll, afterEach, expect } from 'vitest';
import { installNetworkDeny } from './test-network-deny.mjs';

const blocked = [];
const restore = installNetworkDeny({
  file: expect.getState().testPath ?? 'unknown test',
  onBlocked: error => blocked.push(error),
});
// A client may swallow a transport error; the test must still fail.
afterEach(() => {
  const errors = blocked.splice(0);
  if (errors.length)
    throw new AggregateError(
      errors,
      errors.map(error => error.message).join('\n')
    );
});
afterAll(restore);
