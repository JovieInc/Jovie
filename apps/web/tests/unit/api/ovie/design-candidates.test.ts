// @vitest-environment node

import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { privateBlobOptions } from '@/lib/blob/private-store';
import { PrivateStorageUnavailable } from '@/lib/blob/private-upload';

const hoisted = vi.hoisted(() => ({
  resolvePrincipal: vi.fn(),
  put: vi.fn(),
  get: vi.fn(),
  submit: vi.fn(),
  getCard: vi.fn(),
}));

vi.mock('@/lib/blob/private-store', () => ({
  privateBlobOptions: vi.fn(async () => ({
    access: 'private',
    token: 'dedicated',
  })),
}));

vi.mock('@/lib/ovie/mcp/principal', () => ({
  resolveOviePrincipal: hoisted.resolvePrincipal,
}));
vi.mock('@vercel/blob', () => ({ put: hoisted.put }));
vi.mock('@/lib/blob/get-with-retry', () => ({
  getBlobWithRetry: hoisted.get,
}));

vi.mock('@/lib/ovie/summer-card-filing.server', () => ({
  fileSummerCard: hoisted.submit,
}));
vi.mock('@/lib/ovie/summer-cards.server', () => ({
  getSummerCard: hoisted.getCard,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

const { GET, POST } = await import('@/app/api/ovie/design-candidates/route');
const image = await import(
  '@/app/api/ovie/design-candidates/[requestId]/[candidate]/[image]/route'
);

const admin = {
  authenticated: true,
  isAdmin: true,
  subject: 'user-1',
  scopes: [],
};
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const base = 'https://jov.ie/api/ovie/design-candidates';

function submission(overrides: Record<string, unknown> = {}) {
  return {
    schema: 'jovie.design-loop-candidate-submission/v1',
    requestId: 'checkout-1a2b3c4d',
    candidate: '1',
    surface: 'checkout',
    why: 'taste',
    penNodeIds: ['node-1'],
    frame: PNG.toString('base64'),
    render: PNG.toString('base64'),
    ...overrides,
  };
}

function post(body: unknown) {
  return POST(
    new NextRequest(base, { method: 'POST', body: JSON.stringify(body) })
  );
}

describe('/api/ovie/design-candidates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.resolvePrincipal.mockResolvedValue(admin);
    hoisted.put.mockResolvedValue({});
    hoisted.submit.mockImplementation(async input => ({
      outcome: 'created',
      card: { id: 'sc_1', ...input },
    }));
  });

  it('refuses before issuing credentials or writing when storage is unavailable', async () => {
    vi.mocked(privateBlobOptions).mockRejectedValueOnce(
      new PrivateStorageUnavailable()
    );
    const response = await post(submission());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: 'Private uploads are unavailable. Please try again later.',
    });
    expect(hoisted.put).not.toHaveBeenCalled();
  });

  it('refuses a caller who is not the founder', async () => {
    hoisted.resolvePrincipal.mockResolvedValue({ ...admin, isAdmin: false });
    expect((await post(submission())).status).toBe(403);
    expect(hoisted.put).not.toHaveBeenCalled();
  });

  it('stores both images privately and files one card, frame first', async () => {
    const response = await post(submission());
    expect(response.status).toBe(201);
    expect(hoisted.put).toHaveBeenCalledTimes(2);
    for (const [path, , options] of hoisted.put.mock.calls) {
      expect(path).toMatch(
        /^design-loop\/checkout-1a2b3c4d\/1\/(frame|render)-[0-9a-f]{16}\.png$/
      );
      expect(options).toMatchObject({ access: 'private', token: 'dedicated' });
    }
    const card = hoisted.submit.mock.calls[0][0];
    expect(card).toMatchObject({
      kind: 'taste',
      defaultDecision: 'reject',
      idempotencyKey: 'design-loop_checkout-1a2b3c4d_1',
    });
    expect(card.evidence[0]).toMatch(`${base}/checkout-1a2b3c4d/1/frame-`);
    expect(card.evidence[1]).toMatch(`${base}/checkout-1a2b3c4d/1/render-`);
  });

  it('rejects an image that is not a PNG and conflicting resubmits', async () => {
    const notPng = Buffer.from('GIF89a-not-png').toString('base64');
    const bad = await post(submission({ frame: notPng }));
    expect(bad.status).toBe(400);
    await expect(bad.json()).resolves.toEqual({ error: 'frame_not_png' });

    hoisted.submit.mockResolvedValue({ outcome: 'conflict' });
    expect((await post(submission())).status).toBe(409);
  });

  it('reports a lock only for a frame the founder approved', async () => {
    hoisted.getCard.mockResolvedValue({
      status: 'approved',
      resolution: 'founder',
      decidedAt: '2026-12-06T05:00:00.000Z',
      comment: 'Tighter hero',
    });
    const response = await GET(
      new NextRequest(`${base}?requestId=checkout-1a2b3c4d&candidate=1`)
    );
    await expect(response.json()).resolves.toMatchObject({
      status: 'approved',
      locked: true,
      notes: 'Tighter hero',
    });
    hoisted.getCard.mockResolvedValue(null);
    const missing = await GET(
      new NextRequest(`${base}?requestId=checkout-1a2b3c4d&candidate=2`)
    );
    expect(missing.status).toBe(404);
  });

  it('serves a stored image to the founder and validates the name', async () => {
    hoisted.get.mockResolvedValue({
      statusCode: 200,
      stream: new Response(PNG).body,
    });
    const params = (name: string) => ({
      params: Promise.resolve({
        requestId: 'checkout-1a2b3c4d',
        candidate: '1',
        image: name,
      }),
    });
    const ok = await image.GET(
      new NextRequest(`${base}/checkout-1a2b3c4d/1/frame-0123456789abcdef`),
      params('frame-0123456789abcdef')
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(hoisted.get.mock.calls[0][0]).toBe(
      'design-loop/checkout-1a2b3c4d/1/frame-0123456789abcdef.png'
    );
    const bad = await image.GET(
      new NextRequest(`${base}/checkout-1a2b3c4d/1/secrets`),
      params('..%2Fsecrets')
    );
    expect(bad.status).toBe(400);
  });
});
