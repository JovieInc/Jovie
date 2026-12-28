// Import test matchers (lightweight, always needed)
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import { afterEach, expect, vi } from 'vitest';
import { releaseIdleAuthClient } from './auth-client-test-hooks';

expect.extend(matchers);

// Provide baseline env vars for unit tests. These are intentionally lightweight
// defaults that keep server-only helpers from failing fast when environment
// variables aren't configured in the test runtime.
process.env.VITEST ??= 'true';
(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.URL_ENCRYPTION_KEY ??= 'test-encryption-key-32-chars!!';
process.env.STRIPE_PRICE_STANDARD_MONTHLY ??= 'price_pro_monthly';
process.env.STRIPE_PRICE_STANDARD_YEARLY ??= 'price_pro_yearly';
process.env.STRIPE_PRICE_INTRO_MONTHLY ??= 'price_pro';
process.env.STRIPE_PRICE_INTRO_YEARLY ??= 'price_pro_yearly';

// Mock React's cache function globally for all tests
// React cache() is used in server components but doesn't work in test environment
// We mock it to pass through the function unchanged
vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    cache: (fn: (...args: unknown[]) => unknown) => fn,
  };
});

// `server-only` throws when imported in non-Next runtimes; tests should noop it.
vi.mock('server-only', () => ({}));

vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  captureCheckIn: vi.fn(() => 'check-in-id'),
  captureRequestError: vi.fn(),
  captureRouterTransitionStart: vi.fn(),
  addBreadcrumb: vi.fn(),
  withScope: vi.fn(),
  setTag: vi.fn(),
  setExtra: vi.fn(),
  setUser: vi.fn(),
  setContext: vi.fn(),
  init: vi.fn(),
  startSpan: vi.fn((_options, cb) => cb()),
  getClient: vi.fn(() => undefined),
  getCurrentScope: vi.fn(() => ({
    setTag: vi.fn(),
    setExtra: vi.fn(),
    setLevel: vi.fn(),
  })),
  logger: {
    log: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    fatal: vi.fn(),
    disable: vi.fn(),
    enable: vi.fn(),
    isEnabled: vi.fn(() => false),
  },
  breadcrumbsIntegration: vi.fn(() => ({})),
  replayIntegration: vi.fn(() => ({})),
  vercelAIIntegration: vi.fn(() => ({})),
  diagnoseSdkConnectivity: vi.fn(),
}));

// Ensure the DOM is cleaned up between tests to avoid cross-test interference
afterEach(() => {
  cleanup();
  // Run after Testing Library unmounts, while jsdom's `window` still exists.
  releaseIdleAuthClient();
  // A flow keeps its step in this tab (lib/flows/kept-step.ts).
  globalThis.sessionStorage?.clear();
});

// Suppress noisy runtime warnings that depend on optional integrations in tests.
global.console = {
  ...console,
  debug: () => {},
  warn: () => {},
};

// Load browser globals (always needed for jsdom)
export { setupBrowserGlobals } from './setup-browser';
// Load database setup ONLY for integration tests
// Integration tests should import './setup-db' explicitly
// Unit tests skip this entirely
export { setupDatabase } from './setup-db';

// Component mocks are intentionally not imported here.
// The old re-export forced `tests/setup-mocks.ts` to execute for every suite,
// which leaked partial mocks into unrelated tests and broke coverage runs.

// Auto-load browser globals for all tests (lightweight)
import './setup-browser';
