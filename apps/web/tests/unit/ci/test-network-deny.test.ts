// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import Stripe from 'stripe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installNetworkDeny } from '../../../../../scripts/lib/test-network-deny.mjs';
import { hostAllowed } from '../../../../../scripts/lib/test-network-policy.mjs';

const require = createRequire(import.meta.url);
const blocked: Error[] = [];
let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  vi.unstubAllGlobals();
  blocked.length = 0;
});
function install() {
  restore = installNetworkDeny({
    file: 'scenario.test.ts',
    onBlocked: (error: Error) => blocked.push(error),
  });
}

describe('runtime network deny', () => {
  it('blocks unmocked fetch with host, filename and the fix', async () => {
    install();
    await expect(fetch('https://api.stripe.com')).rejects.toThrow(
      /scenario.test.ts: blocked host api.stripe.com.*Mock/
    );
    await expect(fetch(new Request('https://api.stripe.com'))).rejects.toThrow(
      /blocked host api.stripe.com/
    );
  });
  it('catches native undici fetch captured before setup and redirects', async () => {
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
      import assert from 'node:assert/strict';
      import { installNetworkDeny } from './scripts/lib/test-network-deny.mjs';
      const nativeFetch = globalThis.fetch;
      const blocked = [];
      const restore = installNetworkDeny({onBlocked: error => blocked.push(error)});
      try {
        await assert.rejects(nativeFetch('https://api.stripe.com'));
        assert.ok(blocked.some(error => error.message.includes('api.stripe.com')));
      } finally { restore(); }
    `,
      ],
      { cwd: new URL('../../../../../', import.meta.url), stdio: 'pipe' }
    );
    install();
    const server = createServer((_req, res) => {
      res.writeHead(302, { Location: 'https://api.stripe.com' });
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address() as { port: number };
      await expect(fetch(`http://127.0.0.1:${address.port}`)).rejects.toThrow();
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve()))
      );
    }
  });
  it('blocks the real Stripe SDK before it connects', async () => {
    install();
    const stripe = new Stripe('sk_test_x', { maxNetworkRetries: 0 });
    await expect(stripe.customers.list()).rejects.toThrow();
    expect(
      blocked.some(error => error.message.includes('api.stripe.com'))
    ).toBe(true);
  });
  it('passes a replaced fetch transport and an SDK transport stub', async () => {
    install();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] })))
    );
    await expect(fetch('https://api.stripe.com')).resolves.toBeInstanceOf(
      Response
    );
    const stripe = new Stripe('sk_test_x', {
      httpClient: Stripe.createFetchHttpClient(globalThis.fetch),
    });
    await expect(stripe.customers.list()).resolves.toMatchObject({ data: [] });
    expect(blocked).toEqual([]);
  });
  it('blocks Node HTTP, HTTPS and raw sockets as used by undici', () => {
    install();
    expect(() => require('node:http').get('http://api.stripe.com')).toThrow(
      /blocked host/
    );
    expect(() =>
      require('node:https').request({ hostname: 'api.stripe.com' })
    ).toThrow(/blocked host/);
    expect(() =>
      require('node:net').connect({ host: 'api.stripe.com', port: 443 })
    ).toThrow(/blocked host/);
    const { Socket } = require('node:net');
    expect(() => new Socket().connect(443, 'api.stripe.com')).toThrow(
      /blocked host/
    );
    expect(() => new Socket().connect('443', 'api.stripe.com')).toThrow(
      /blocked host/
    );
  });
  it('allows loopback HTTP and fetch and rejects deceptive host suffixes', async () => {
    install();
    const server = createServer((_req, res) => res.end('fixture'));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address() as { port: number };
      expect(
        await (await fetch(`http://127.0.0.1:${address.port}`)).text()
      ).toBe('fixture');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve()))
      );
    }
    for (const host of [
      'localhost',
      '127.0.0.1',
      '::1',
      'demo.test',
      'demo.invalid',
      'example.com',
    ])
      expect(hostAllowed(host)).toBe(true);
    for (const host of [
      'localhost.evil.com',
      'example.com.evil.com',
      'api.stripe.com',
    ])
      expect(hostAllowed(host)).toBe(false);
  });
});
