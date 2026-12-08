import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { limit, returning, requireOwnedReleaseProfile } = vi.hoisted(() => ({
  limit: vi.fn(),
  returning: vi.fn(),
  requireOwnedReleaseProfile: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit }) }) }),
    update: () => ({ set: () => ({ where: () => ({ returning }) }) }),
  },
}));
vi.mock('@/lib/releases/owned-profile', () => ({ requireOwnedReleaseProfile }));

import {
  loadReleaseFaceReview,
  saveReleaseFaceReview,
} from '@/lib/releases/face-review.server';

const profileId = 'profile-id';
const releaseId = 'release-id';
const artworkUrl = 'https://example.com/release.jpg';
const artworkKey = createHash('sha256').update(artworkUrl).digest('hex');

function reviewInput(key = artworkKey) {
  return { artworkKey: key, faceNumber: '1', status: 'approved' };
}

beforeEach(() => {
  vi.resetAllMocks();
  limit.mockResolvedValue([{ title: 'Release', artworkUrl }]);
  returning.mockResolvedValue([{ id: releaseId }]);
});

describe('release face review persistence', () => {
  it('requires profile ownership before writing', async () => {
    requireOwnedReleaseProfile.mockRejectedValueOnce(new Error('Unauthorized'));
    await expect(
      saveReleaseFaceReview(profileId, releaseId, reviewInput())
    ).rejects.toThrow('Unauthorized');
    expect(limit).not.toHaveBeenCalled();
    expect(returning).not.toHaveBeenCalled();
  });

  it('returns the current artwork and saves a valid review', async () => {
    await expect(loadReleaseFaceReview(profileId, releaseId)).resolves.toEqual({
      title: 'Release',
      artworkUrl,
      artworkKey,
      faces: [],
    });
    await expect(
      saveReleaseFaceReview(profileId, releaseId, reviewInput())
    ).resolves.toBe('saved');
    expect(requireOwnedReleaseProfile).toHaveBeenCalledWith(profileId);
    expect(returning).toHaveBeenCalledOnce();
  });

  it('rejects a form for replaced artwork without writing', async () => {
    await expect(
      saveReleaseFaceReview(profileId, releaseId, reviewInput('0'.repeat(64)))
    ).resolves.toBe('artwork-changed');
    expect(returning).not.toHaveBeenCalled();
  });

  it('reports a stale form when the release changes before the update', async () => {
    returning.mockResolvedValueOnce([]);
    await expect(
      saveReleaseFaceReview(profileId, releaseId, reviewInput())
    ).resolves.toBe('artwork-changed');
  });
});
