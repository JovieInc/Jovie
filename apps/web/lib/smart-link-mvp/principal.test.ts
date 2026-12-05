import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  getOptionalAuth: vi.fn(),
  getClientIP: vi.fn(() => '192.0.2.10'),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/cached', () => ({
  getOptionalAuth: auth.getOptionalAuth,
}));
vi.mock('@/lib/rate-limit', () => ({
  getClientIP: auth.getClientIP,
}));

import { resolveLinkActor } from './principal';

describe('resolveLinkActor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.getClientIP.mockReturnValue('192.0.2.10');
  });

  it('uses the Better Auth user when present', async () => {
    auth.getOptionalAuth.mockResolvedValue({ userId: 'user_1' });
    await expect(
      resolveLinkActor(new Request('https://jov.ie/api/links'))
    ).resolves.toEqual({
      userId: 'user_1',
      anonymousSubjectHash: null,
    });
  });

  it('hashes the client IP for anonymous callers', async () => {
    auth.getOptionalAuth.mockResolvedValue({ userId: null });
    const actor = await resolveLinkActor(
      new Request('https://jov.ie/api/links')
    );
    expect(actor.userId).toBeNull();
    expect(actor.anonymousSubjectHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('stays anonymous when session lookup throws', async () => {
    auth.getOptionalAuth.mockRejectedValue(new Error('no request scope'));
    const actor = await resolveLinkActor(
      new Request('https://jov.ie/api/links')
    );
    expect(actor.userId).toBeNull();
    expect(actor.anonymousSubjectHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
