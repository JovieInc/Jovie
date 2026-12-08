import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hostAllowed, reservedHost } from '../test-network-policy.mjs';

const root = new URL('../../../', import.meta.url);
const policy = JSON.parse(
  readFileSync(new URL('config/test-network-allowlist.json', root), 'utf8')
);

describe('test network allowlist schema', () => {
  it('covers every registered provider with a complete, unique row', () => {
    expect(policy.schema).toBe('jovie.test-network-allowlist/v1');
    const registry = JSON.parse(
      readFileSync(new URL('packages/api-client/providers.json', root), 'utf8')
    );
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
      'apps/web/tests/setup.ts',
      'apps/web/tests/setup-optimized.ts',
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
