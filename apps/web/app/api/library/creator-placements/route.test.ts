import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  access: vi.fn(),
  preview: vi.fn(),
  importPlacements: vi.fn(),
  load: vi.fn(),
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
vi.mock('@/lib/library/creator-placements/store.server', async () => {
  class PlacementImportError extends Error {
    constructor(
      readonly code: string,
      message: string
    ) {
      super(message);
    }
  }
  return {
    PlacementImportError,
    previewThematicPlacementImport: hoisted.preview,
    importThematicPlacements: hoisted.importPlacements,
    loadReleaseVideoPlacements: hoisted.load,
  };
});

const { GET, POST } = await import('./route');
const { PlacementImportError } = await import(
  '@/lib/library/creator-placements/store.server'
);
const { ThematicCsvError } = await import(
  '@/lib/library/creator-placements/thematic-csv'
);

const PROFILE = '00000000-0000-4000-8000-000000000001';
const RELEASE = '00000000-0000-4000-8000-000000000002';
const USER = '00000000-0000-4000-8000-000000000009';
const URL_BASE = 'https://jov.ie/api/library/creator-placements';

function post(body: unknown) {
  return POST(
    new NextRequest(URL_BASE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.requireAuth.mockResolvedValue({ userId: USER, error: null });
  hoisted.access.mockResolvedValue({ ok: true });
});

describe('GET /api/library/creator-placements', () => {
  it('validates the query', async () => {
    const response = await GET(
      new NextRequest(`${URL_BASE}?creatorProfileId=x`)
    );
    expect(response.status).toBe(400);
  });

  it('refuses a workspace the user cannot manage', async () => {
    hoisted.access.mockResolvedValue({ ok: false, reason: 'not_member' });
    const response = await GET(
      new NextRequest(
        `${URL_BASE}?creatorProfileId=${PROFILE}&releaseId=${RELEASE}`
      )
    );
    expect(response.status).toBe(403);
    expect(hoisted.load).not.toHaveBeenCalled();
  });

  it('returns 404 for a release outside the workspace and the view otherwise', async () => {
    const request = () =>
      new NextRequest(
        `${URL_BASE}?creatorProfileId=${PROFILE}&releaseId=${RELEASE}`
      );
    hoisted.load.mockResolvedValueOnce(null);
    expect((await GET(request())).status).toBe(404);
    hoisted.load.mockResolvedValueOnce({ placementCount: 0, recordings: [] });
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(await response.json()).toEqual({
      placements: { placementCount: 0, recordings: [] },
    });
  });
});

describe('POST /api/library/creator-placements', () => {
  it('previews an export for a managed workspace', async () => {
    hoisted.preview.mockResolvedValue({ songs: [] });
    const response = await post({
      mode: 'preview',
      creatorProfileId: PROFILE,
      csvText: 'a',
    });
    expect(response.status).toBe(200);
    expect(hoisted.preview).toHaveBeenCalledWith({
      mode: 'preview',
      creatorProfileId: PROFILE,
      csvText: 'a',
    });
  });

  it('imports with the authenticated actor and confirmed mappings only', async () => {
    hoisted.importPlacements.mockResolvedValue({ importId: 'i' });
    const response = await post({
      mode: 'import',
      creatorProfileId: PROFILE,
      csvText: 'a',
      observedAt: '2024-03-01T00:00:00Z',
      mappings: { 'isrc:USS1Z2400001': RELEASE },
    });
    expect(response.status).toBe(200);
    expect(hoisted.importPlacements).toHaveBeenCalledWith({
      creatorProfileId: PROFILE,
      actorUserId: USER,
      csvText: 'a',
      observedAt: new Date('2024-03-01T00:00:00Z'),
      mappings: { 'isrc:USS1Z2400001': RELEASE },
    });
  });

  it('rejects malformed payloads and unmanaged workspaces', async () => {
    expect(
      (await post({ mode: 'import', creatorProfileId: PROFILE })).status
    ).toBe(400);
    hoisted.access.mockResolvedValue({ ok: false });
    expect(
      (await post({ mode: 'preview', creatorProfileId: PROFILE, csvText: 'a' }))
        .status
    ).toBe(403);
  });

  it('maps parser and mapping errors to client statuses', async () => {
    hoisted.preview.mockRejectedValueOnce(
      new ThematicCsvError('No song column found')
    );
    const unreadable = await post({
      mode: 'preview',
      creatorProfileId: PROFILE,
      csvText: 'a',
    });
    expect(unreadable.status).toBe(422);
    expect(await unreadable.json()).toEqual({ error: 'No song column found' });

    const importBody = {
      mode: 'import',
      creatorProfileId: PROFILE,
      csvText: 'a',
      observedAt: '2024-03-01T00:00:00Z',
      mappings: {},
    };
    hoisted.importPlacements.mockRejectedValueOnce(
      new PlacementImportError('invalid_mapping', 'outside')
    );
    expect((await post(importBody)).status).toBe(403);
    hoisted.importPlacements.mockRejectedValueOnce(
      new PlacementImportError('empty', 'none')
    );
    expect((await post(importBody)).status).toBe(422);
    hoisted.importPlacements.mockRejectedValueOnce(new Error('boom'));
    expect((await post(importBody)).status).toBe(500);
  });
});
