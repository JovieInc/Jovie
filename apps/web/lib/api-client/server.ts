import 'server-only';

// api-budget: github-user-core 0/hr - factory wrappers only; outbound spend on HUD callers
// api-budget: linear-requests 0/hr - factory wrappers only; outbound spend on HUD callers

import {
  type ApiClient,
  type ApiClientOptions,
  createApiClient,
  createGitHubClient,
  createLinearClient,
  type GitHubClient,
  type GitHubClientOptions,
  type LedgerStore,
  type LinearClient,
  type LinearClientOptions,
} from '@jovie/api-client';

import { getWebLedgerStore } from './ledger-bridge';

type WithOptionalStore<T extends { store?: LedgerStore }> = Omit<T, 'store'> & {
  readonly store?: LedgerStore;
};

export function createWebApiClient(
  options: WithOptionalStore<ApiClientOptions>
): ApiClient {
  return createApiClient({
    ...options,
    store: options.store ?? getWebLedgerStore(),
  });
}

export function createWebGitHubClient(
  options: WithOptionalStore<GitHubClientOptions>
): GitHubClient {
  return createGitHubClient({
    ...options,
    store: options.store ?? getWebLedgerStore(),
  });
}

export function createWebLinearClient(
  options: WithOptionalStore<LinearClientOptions>
): LinearClient {
  return createLinearClient({
    ...options,
    store: options.store ?? getWebLedgerStore(),
  });
}
