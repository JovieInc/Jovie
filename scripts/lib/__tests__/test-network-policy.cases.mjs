import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import policy from '../../../config/test-network-allowlist.json' with {
  type: 'json',
};
import registry from '../../../packages/api-client/providers.json' with {
  type: 'json',
};
import {
  browserNetworkCommands,
  installBrowserNetworkDeny,
} from '../test-browser-network-deny.mjs';
import { hostAllowed, reservedHost } from '../test-network-policy.mjs';

const root = new URL('../../../', import.meta.url);
export function defineNetworkPolicyTests() {
  describe('test network allowlist schema', () => {
    it('selects the real CI hermetic runner for both policy JSON inputs', async () => {
      const { SCRIPT_CONTRACT_VITEST_TESTS } = await import(
        '../../ci-fast-lanes.mjs'
      );
      const { testsAffectedBy } = await import('../test-file-dependencies.mjs');
      for (const file of [
        'config/test-network-allowlist.json',
        'packages/api-client/providers.json',
      ])
        expect(
          testsAffectedBy(
            SCRIPT_CONTRACT_VITEST_TESTS,
            [file],
            fileURLToPath(root)
          ),
          file
        ).toContain('scripts/lib/__tests__/hermetic-ci-guard.test.mjs');
    });

    it('reinstalls per file without isolation and fails even when a test swallows the error', () => {
      const directory = mkdtempSync(join(tmpdir(), 'network-deny-'));
      try {
        symlinkSync(
          fileURLToPath(new URL('node_modules', root)),
          join(directory, 'node_modules'),
          'dir'
        );
        writeFileSync(
          join(directory, 'transport.mjs'),
          "globalThis.fetch = async () => new Response('fixture');\n"
        );
        for (const file of ['a', 'b'])
          writeFileSync(
            join(directory, `${file}.test.mjs`),
            `import {it} from 'vitest'; it('swallows a blocked attempt', async () => { await fetch('https://api.stripe.com').catch(() => {}); });`
          );
        const setup = fileURLToPath(
          new URL('scripts/lib/test-network-setup.mjs', root)
        );
        writeFileSync(
          join(directory, 'vitest.config.mjs'),
          `export default { test: { environment: 'node', setupFiles: [${JSON.stringify(join(directory, 'transport.mjs'))}, ${JSON.stringify(setup)}], sequence: {setupFiles: 'list'} } };`
        );
        const result = spawnSync(
          process.execPath,
          [
            fileURLToPath(
              new URL('vitest.mjs', import.meta.resolve('vitest/package.json'))
            ),
            'run',
            '--root',
            directory,
            '--config',
            join(directory, 'vitest.config.mjs'),
            '--no-isolate',
            '--maxWorkers=1',
          ],
          { encoding: 'utf8', timeout: 30_000, maxBuffer: 1 << 20 }
        );
        const output = `${result.stdout}\n${result.stderr}`;
        expect(result.status, output).toBe(1);
        expect(output).toContain('a.test.mjs: blocked host api.stripe.com');
        expect(output).toContain('b.test.mjs: blocked host api.stripe.com');
        expect(output).toContain('2 failed');
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
    it('blocks browser resources and preserves the route fallback used by installed mocks', async () => {
      const handlers = [];
      await installBrowserNetworkDeny(
        {
          route: async (_pattern, callback) => {
            handlers.push(callback);
          },
        },
        'browser.test.ts'
      );
      expect(handlers).toHaveLength(1);
      const [handler] = handlers;
      const fallback = vi.fn();
      const abort = vi.fn();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await handler({
          request: () => ({ url: () => 'http://localhost:3000/fixture' }),
          fallback,
          abort,
        });
        expect(fallback).toHaveBeenCalledOnce();
        expect(abort).not.toHaveBeenCalled();
        await handler({
          request: () => ({ url: () => 'https://api.stripe.com/pixel' }),
          fallback,
          abort,
        });
        expect(abort).toHaveBeenCalledWith('blockedbyclient');
        expect(error).toHaveBeenCalledWith(
          expect.stringContaining(
            'browser.test.ts: blocked host api.stripe.com'
          )
        );
      } finally {
        error.mockRestore();
      }
    });
    it('fails browser Vitest on swallowed resource errors and drains each test independently', async () => {
      const handlers = [];
      const context = {
        route: async (_pattern, callback) => {
          handlers.push(callback);
        },
      };
      await browserNetworkCommands.installNetworkDeny({
        context,
        testPath: 'browser.test.ts',
      });
      expect(handlers).toHaveLength(1);
      const [handler] = handlers;
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await handler({
          request: () => ({ url: () => 'https://api.stripe.com/pixel' }),
          fallback: vi.fn(),
          abort: vi.fn(),
        });
        await expect(
          browserNetworkCommands.assertNoBlockedNetworkRequests({ context })
        ).rejects.toThrow(/browser.test.ts: blocked host api.stripe.com/);
        await expect(
          browserNetworkCommands.assertNoBlockedNetworkRequests({ context })
        ).resolves.toBeUndefined();
      } finally {
        error.mockRestore();
      }
    });
    it('covers every registered provider with a complete, unique row', () => {
      expect(policy.schema).toBe('jovie.test-network-allowlist/v1');
      const ids = policy.providers.map(row => row.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const [id, provider] of Object.entries(registry.providers)) {
        const row = policy.providers.find(row => row.id === id);
        expect(row, id).toBeDefined();
        expect(row.hosts).toEqual(expect.arrayContaining(provider.hosts));
      }
      for (const row of policy.providers) {
        expect(Object.keys(row).sort()).toEqual([
          'cap',
          'hosts',
          'id',
          'liveIn',
          'owner',
          'reason',
          'secrets',
          'tier',
        ]);
        expect(['T0', 'T1', 'T2']).toContain(row.tier);
        expect(['never', 'live-contract', 'postdeploy', 'schedule']).toContain(
          row.liveIn
        );
        for (const field of ['id', 'owner', 'reason'])
          expect(row[field].length).toBeGreaterThan(0);
        expect(Array.isArray(row.hosts)).toBe(true);
        for (const host of row.hosts)
          expect(host).toMatch(/^(?:\*\.)?[a-z0-9.-]+$/u);
        expect(Array.isArray(row.secrets)).toBe(true);
        for (const secret of row.secrets)
          expect(secret).toMatch(/^[A-Z][A-Z0-9_]+$/u);
        expect(
          row.cap === null || (Number.isInteger(row.cap) && row.cap > 0)
        ).toBe(true);
      }
    });
    it('never authorizes external calls on PR/MQ and limits live hosts to their declared lane', () => {
      for (const row of policy.providers)
        for (const host of row.hosts) {
          expect(hostAllowed(host, 'T0')).toBe(false);
          expect(hostAllowed(host, 'T1')).toBe(false);
        }
      expect(hostAllowed('api.spotify.com', 'T2', 'live-contract')).toBe(true);
      expect(hostAllowed('api.spotify.com', 'T2', 'postdeploy')).toBe(false);
      expect(hostAllowed('api.stripe.com', 'T2', 'live-contract')).toBe(false);
      expect(reservedHost('localhost.attacker.com')).toBe(false);
      expect(reservedHost('service.test')).toBe(true);
      expect(reservedHost('EXAMPLE.COM.')).toBe(true);
    });
    it('loads deny setup in minimal configs and the shared standard setups', () => {
      for (const file of [
        'apps/web/vitest.config.fast.mts',
        'apps/web/vitest.config.ci.mts',
        'apps/web/vitest.config.mjs',
        'apps/web/vitest.config.golden-eval.mts',
        'apps/web/lib/eval/adversarial/vitest.config.real-eval.mts',
        'apps/web/vitest.config.minimal.mts',
        'apps/web/vitest.config.api-perf.mts',
        'apps/web/vitest.config.ci-contracts.mts',
      ])
        expect(readFileSync(new URL(file, root), 'utf8'), file).toContain(
          'test-network-setup.mjs'
        );
      for (const file of [
        'apps/web/playwright.config.ts',
        'apps/web/playwright.config.smoke.ts',
        'apps/web/playwright.config.smoke.mobile.ts',
        'apps/web/playwright.config.noauth.ts',
      ])
        expect(readFileSync(new URL(file, root), 'utf8'), file).toContain(
          '**/*.live.spec.ts'
        );
    });
  });
}
