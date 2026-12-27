import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ entitlements: vi.fn(), ask: vi.fn() }));
vi.mock('@/lib/ovie/privacy-lock/access', () => ({
  getOvieOperatorEntitlements: mocks.entitlements,
}));
vi.mock('@/lib/claim/artist-proof.server', () => ({
  requestMoreProof: mocks.ask,
}));

import { POST } from './route';

const PROFILE = '11111111-2222-4333-8444-555555555555';
const ask = (profileId = PROFILE) =>
  POST(
    new NextRequest(
      `https://jov.ie/api/admin/claim-verifications/${profileId}/more-proof`,
      { method: 'POST' }
    ),
    { params: Promise.resolve({ profileId }) }
  );

describe('ask for more proof', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.entitlements.mockResolvedValue({
      isAuthenticated: true,
      isAdmin: true,
    });
    mocks.ask.mockResolvedValue(true);
  });

  it('needs an admin with a fresh passkey check', async () => {
    mocks.entitlements.mockResolvedValue({
      isAuthenticated: true,
      isAdmin: false,
    });
    expect((await ask()).status).toBe(403);
    expect(mocks.entitlements).toHaveBeenCalledWith();
    expect(mocks.ask).not.toHaveBeenCalled();
  });

  it('asks once for a claim with proof waiting', async () => {
    expect((await ask()).status).toBe(200);
    expect(mocks.ask).toHaveBeenCalledWith(PROFILE);
    mocks.ask.mockResolvedValue(false);
    expect((await ask()).status).toBe(409);
  });

  it('refuses an id that is not a profile', async () => {
    expect((await ask('nope')).status).toBe(404);
    expect(mocks.ask).not.toHaveBeenCalled();
  });
});
