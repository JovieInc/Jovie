import { createRequire, syncBuiltinESMExports } from 'node:module';
import { hostAllowed, networkError } from './test-network-policy.mjs';

const require = createRequire(import.meta.url);
const http = require('node:http');
const https = require('node:https');
const { Socket } = require('node:net');

/**
 * Block before I/O. Socket guard also catches undici clients and redirects.
 * @param {{file?: string, onBlocked?: (error: Error) => void}} [options]
 */
export function installNetworkDeny({
  file = 'unknown test',
  onBlocked = () => {},
} = {}) {
  const restores = [];
  function check(host) {
    if (hostAllowed(host)) return;
    const error = networkError(host, file);
    onBlocked(error);
    throw error;
  }
  function patch(object, key, wrap) {
    const original = object[key];
    object[key] = wrap(original);
    restores.push(() => {
      object[key] = original;
    });
  }
  patch(
    globalThis,
    'fetch',
    original =>
      async function (input, init) {
        const url = new URL(
          typeof input === 'object' && 'url' in input
            ? input.url
            : String(input)
        );
        if (/^https?:$/u.test(url.protocol)) check(url.hostname);
        return original.call(this, input, init);
      }
  );
  for (const [transport, protocol] of [
    [http, 'http:'],
    [https, 'https:'],
  ]) {
    for (const method of ['request', 'get']) {
      patch(
        transport,
        method,
        original =>
          function (input, ...args) {
            const options =
              typeof input === 'string' || input instanceof URL
                ? {
                    hostname: new URL(input).hostname,
                    ...(typeof args[0] === 'object' ? args[0] : {}),
                  }
                : (input ?? {});
            const host = options.hostname ?? options.host ?? 'localhost';
            check(
              host === '::1' ? host : new URL(`${protocol}//${host}`).hostname
            );
            return original.call(this, input, ...args);
          }
      );
    }
  }
  patch(
    Socket.prototype,
    'connect',
    original =>
      function (...args) {
        // net normalizes the overloads to an array when http/undici call connect.
        const normalized = Array.isArray(args[0]) ? args[0] : args;
        const first = normalized[0];
        if (typeof first === 'object') {
          if (!first.path) check(first.host ?? first.hostname ?? 'localhost');
        } else if (typeof first === 'number') {
          check(
            typeof normalized[1] === 'string' ? normalized[1] : 'localhost'
          );
        } else if (typeof first === 'string' && /^\d+$/u.test(first)) {
          check(
            typeof normalized[1] === 'string' ? normalized[1] : 'localhost'
          );
        }
        return original.apply(this, args);
      }
  );
  syncBuiltinESMExports();
  return () => {
    for (const restore of restores.reverse()) restore();
    syncBuiltinESMExports();
  };
}
