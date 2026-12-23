import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  requireKitAccess: vi.fn(),
  openKitArtboard: vi.fn(),
  readKitCollection: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('next/navigation', () => ({ notFound: h.notFound }));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext: h.getSessionContext,
}));
vi.mock('@/lib/kits/kit-artboard.server', () => ({
  openKitArtboard: h.openKitArtboard,
}));
vi.mock('@/lib/kits/kit-library.server', () => ({
  KitLibraryError: class extends Error {
    constructor(
      readonly code: string,
      message: string
    ) {
      super(message);
    }
  },
  readKitCollection: h.readKitCollection,
  requireKitAccess: h.requireKitAccess,
}));
vi.mock('./KitArtboard', () => ({ KitArtboard: () => null }));

const { KitArtboardView } = await import('./KitArtboardView');
const { KitLibraryError } = await import('@/lib/kits/kit-library.server');

const KIT = '55555555-5555-4555-8555-555555555555';

describe('KitArtboardView release gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.getSessionContext.mockResolvedValue({
      profile: { id: 'profile-1' },
      user: { id: 'user-1' },
    });
  });

  it('is a 404 for a creator without the KIT_LIBRARY flag', async () => {
    h.requireKitAccess.mockRejectedValue(
      new KitLibraryError('kit_not_found', 'Kit not found')
    );
    await expect(KitArtboardView({ kitId: KIT })).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    expect(h.openKitArtboard).not.toHaveBeenCalled();
    expect(h.readKitCollection).not.toHaveBeenCalled();
  });

  it('renders the artboard for a flagged creator', async () => {
    h.requireKitAccess.mockResolvedValue(undefined);
    h.openKitArtboard.mockResolvedValue({ head: { revision: 1 } });
    h.readKitCollection.mockResolvedValue({ kit: { id: KIT } });
    const view = await KitArtboardView({ kitId: KIT });
    expect(view.props).toEqual({
      initialBoard: { head: { revision: 1 } },
      collection: { kit: { id: KIT } },
    });
  });

  it('is a 404 for a malformed kit id before any access check', async () => {
    await expect(KitArtboardView({ kitId: 'nope' })).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    expect(h.requireKitAccess).not.toHaveBeenCalled();
  });
});
