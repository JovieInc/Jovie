import { describe, expect, it } from 'vitest';
import { isDeploymentSkewError } from './deployment-skew';

describe('isDeploymentSkewError', () => {
  it.each([
    'Failed to load chunk /_next/static/chunks/0a1b2c.js from module 123',
    'Loading chunk 482 failed.',
    'Loading CSS chunk 12 failed.',
    'Failed to fetch dynamically imported module: https://jov.ie/x.js',
    'Importing a module script failed.',
    'Server Action "abc" was not found on the server.',
    'Failed to find Server Action "abc".',
  ])('recognizes %s', message => {
    expect(isDeploymentSkewError(new Error(message))).toBe(true);
  });

  it('recognizes errors by name', () => {
    const error = new Error('boom');
    error.name = 'ChunkLoadError';
    expect(isDeploymentSkewError(error)).toBe(true);
  });

  it.each([
    new Error('Request timed out'),
    new TypeError("Cannot read properties of undefined (reading 'id')"),
    'Loading chunk 1 failed.',
    null,
  ])('ignores %s', value => {
    expect(isDeploymentSkewError(value)).toBe(false);
  });
});
