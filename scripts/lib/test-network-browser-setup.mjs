import { afterAll, afterEach, expect } from 'vitest';
import { hostAllowed, networkError } from './test-network-policy.mjs';

const blocked = [];
const nativeFetch = globalThis.fetch;
const nativeOpen = globalThis.XMLHttpRequest?.prototype.open;
function check(input) {
  const url = new URL(
    typeof input === 'object' && 'url' in input ? input.url : String(input),
    globalThis.location?.href
  );
  if (!/^https?:$/u.test(url.protocol) || hostAllowed(url.hostname)) return;
  const error = networkError(
    url.hostname,
    expect.getState().testPath ?? 'browser test'
  );
  blocked.push(error);
  throw error;
}
globalThis.fetch = async function (input, init) {
  check(input);
  return nativeFetch.call(this, input, init);
};
if (nativeOpen) {
  globalThis.XMLHttpRequest.prototype.open = function (...args) {
    check(args[1]);
    return nativeOpen.apply(this, args);
  };
}
afterEach(() => {
  const errors = blocked.splice(0);
  if (errors.length)
    throw new AggregateError(
      errors,
      errors.map(error => error.message).join('\n')
    );
});
afterAll(() => {
  globalThis.fetch = nativeFetch;
  if (nativeOpen) globalThis.XMLHttpRequest.prototype.open = nativeOpen;
});
