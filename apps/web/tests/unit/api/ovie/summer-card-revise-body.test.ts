// @vitest-environment node

import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CopyFloorViolationError } from '@/lib/copy/outbound-floor';

const hoisted = vi.hoisted(() => ({
  resolvePrincipal: vi.fn(),
  revise: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('@/lib/ovie/mcp/principal', () => ({
  resolveOviePrincipal: hoisted.resolvePrincipal,
}));
vi.mock('@/lib/ovie/summer-card-filing.server', () => ({
  reviseCustomerVoiceReplySummerCard: hoisted.revise,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureError,
}));

const { POST } = await import(
  '@/app/api/ovie/summer-cards/[id]/revise-body/route'
);

const CARD_ID = 'sc_0123456789abcdef0123456789abcdef';
const admin = {
  authenticated: true,
  isAdmin: true,
  subject: 'user-1',
  email: 'founder@jov.ie',
  scopes: ['ovie:read', 'ovie:write'],
};

function call(body: unknown, id = CARD_ID) {
  return POST(
    new NextRequest(`https://jov.ie/api/ovie/summer-cards/${id}/revise-body`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );
}

describe('POST /api/ovie/summer-cards/[id]/revise-body', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.resolvePrincipal.mockResolvedValue(admin);
    hoisted.revise.mockResolvedValue({ status: 'revised', httpStatus: 200 });
  });

  it('returns 404 for invalid card ids', async () => {
    const response = await call({ text: 'Hi' }, 'not-a-card');
    expect(response.status).toBe(404);
    expect(hoisted.revise).not.toHaveBeenCalled();
  });

  it('returns 403 for a principal without the ovie:write scope', async () => {
    hoisted.resolvePrincipal.mockResolvedValue({
      ...admin,
      scopes: ['ovie:read'],
    });
    const response = await call({ text: 'Hi Sam — updated draft.' });
    expect(response.status).toBe(403);
    expect(hoisted.revise).not.toHaveBeenCalled();
  });

  it('returns revised when Summer accepts the new draft', async () => {
    const response = await call({ text: 'Hi Sam — updated draft.' });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: 'revised' });
    expect(hoisted.revise).toHaveBeenCalledWith(
      CARD_ID,
      'Hi Sam — updated draft.'
    );
  });

  it('surfaces refuse codes from the filing layer', async () => {
    hoisted.revise.mockResolvedValue({
      status: 'refused',
      code: 'not_editable',
      httpStatus: 409,
    });
    const response = await call({ text: 'Hi' });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: 'not_editable' });
  });

  it('maps copy-floor violations without recording a 503', async () => {
    hoisted.revise.mockRejectedValue(
      new CopyFloorViolationError('customer-voice-reply:sc_1', ['em-dash'])
    );
    const response = await call({ text: 'Hi team' });
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: 'copy_floor',
    });
    expect(hoisted.captureError).not.toHaveBeenCalled();
  });

  it('returns 503 when the filing layer throws unexpectedly', async () => {
    hoisted.revise.mockRejectedValue(new Error('summer down'));
    const response = await call({ text: 'Hi' });
    expect(response.status).toBe(503);
    expect(hoisted.captureError).toHaveBeenCalled();
  });
});
