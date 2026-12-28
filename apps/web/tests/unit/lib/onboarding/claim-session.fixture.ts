import { vi } from 'vitest';

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'user_1' }),
}));
vi.mock('@/lib/onboarding/session', () => ({
  getCurrentOnboardingSessionId: async () => 'session',
  clearOnboardingSessionCookie: vi.fn(),
}));
vi.mock('@/lib/analytics/signup-replay.server', () => ({
  linkOnboardingSessionReplaysToUser: async () => undefined,
}));
vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: async () => false,
}));
vi.mock('@/lib/onboarding/claim-waitlist-receipt', () => ({
  createWaitlistReceiptOrThrow: vi.fn(),
  hasWaitlistIntakeIdentity: vi.fn(),
  WaitlistIntakeRequiredError: class extends Error {},
  WaitlistPersistenceError: class extends Error {},
}));
vi.mock('@/lib/onboarding/finished-interview.server', () => ({
  findUnfinishedOnboardingConversation: async () => null,
}));
vi.mock('@/app/onboarding/actions/activate-trial', () => ({
  activateTrial: vi.fn(),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'jv_acquisition_id'
        ? { value: '9b0c2f4e-1d2a-4c3b-8e5f-0a1b2c3d4e5f' }
        : undefined,
  }),
}));
