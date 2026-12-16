import { MemoryLedgerStore } from '@jovie/api-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const hoisted = vi.hoisted(() => ({
  getWebLedgerStore: vi.fn(),
  createGitHubClient: vi.fn(() => ({ rest: vi.fn() })),
}));

vi.mock('./ledger-bridge', async importOriginal => {
  const actual = await importOriginal<typeof import('./ledger-bridge')>();
  return {
    ...actual,
    getWebLedgerStore: hoisted.getWebLedgerStore,
  };
});

vi.mock('@jovie/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@jovie/api-client')>();
  return {
    ...actual,
    createGitHubClient: hoisted.createGitHubClient,
  };
});

describe('createWebGitHubClient', () => {
  beforeEach(() => {
    hoisted.getWebLedgerStore.mockReset();
    hoisted.createGitHubClient.mockClear();
    vi.resetModules();
  });

  it('wires the shared web ledger store by default', async () => {
    const store = new MemoryLedgerStore();
    hoisted.getWebLedgerStore.mockReturnValue(store);
    const { createWebGitHubClient } = await import('./server');
    createWebGitHubClient({ token: 'test-token' });
    expect(hoisted.createGitHubClient).toHaveBeenCalledWith({
      token: 'test-token',
      store,
    });
  });

  it('allows an explicit store override', async () => {
    const other = new MemoryLedgerStore();
    hoisted.getWebLedgerStore.mockReturnValue(new MemoryLedgerStore());
    const { createWebGitHubClient } = await import('./server');
    createWebGitHubClient({ token: 't', store: other });
    expect(hoisted.createGitHubClient).toHaveBeenCalledWith({
      token: 't',
      store: other,
    });
  });
});
