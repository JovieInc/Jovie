import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CsvImportError } from '@/lib/utils/csv-import';

const hoisted = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  access: vi.fn(),
  planOldLinks: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuth: hoisted.requireAuth,
}));
vi.mock('@/lib/auth/profile-access', () => ({
  getExactProfileAccess: hoisted.access,
}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/library/old-links/store.server', () => ({
  planOldLinks: hoisted.planOldLinks,
}));

const { POST } = await import('./route');

const USER = '00000000-0000-4000-8000-000000000009';
const body = {
  creatorProfileId: '00000000-0000-4000-8000-000000000001',
  csvText: 'Title,Link\nGlow,https://ffm.example.test/glow',
};
const post = (payload: unknown) =>
  POST(
    new NextRequest('https://jov.ie/api/library/old-links', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    undefined
  );

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.requireAuth.mockResolvedValue({ userId: USER, error: null });
  hoisted.access.mockResolvedValue({ ok: true, ownerUserId: USER });
});

describe('POST /api/library/old-links', () => {
  it('returns the plan for a workspace the user can manage', async () => {
    hoisted.planOldLinks.mockResolvedValue({ matches: [], matchedCount: 0 });
    const response = await post(body);
    expect(await response.json()).toEqual({
      plan: { matches: [], matchedCount: 0 },
    });
    expect(hoisted.planOldLinks).toHaveBeenCalledWith({
      ...body,
      actorUserId: USER,
    });
  });

  it('refuses other workspaces, unknown bodies and unreadable files', async () => {
    expect((await post({ ...body, write: true })).status).toBe(400);
    hoisted.planOldLinks.mockRejectedValue(
      new CsvImportError('No link column found')
    );
    expect((await post(body)).status).toBe(422);
    hoisted.planOldLinks.mockClear();
    hoisted.access.mockResolvedValue({ ok: false, reason: 'forbidden' });
    expect((await post(body)).status).toBe(403);
    expect(hoisted.planOldLinks).not.toHaveBeenCalled();
  });
});
