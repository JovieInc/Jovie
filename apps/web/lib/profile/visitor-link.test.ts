import { describe, expect, it } from 'vitest';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { PRIVATE_LAUNCH_FIXTURE } from '@/lib/synthetic/private-launch-fixture';
import { profileVisitorBlocker, releaseVisitorBlocker } from './visitor-link';

const profile = {
  id: 'paper',
  usernameNormalized: 'paper-satellites',
  isPublic: true,
};
const release = {
  id: 'ferry',
  slug: 'night-ferry',
  status: 'released',
  releaseDate: '2020-01-01',
  artworkUrl: 'cover.jpg',
  providers: [{ url: 'https://example.org/ferry' }],
} as ReleaseViewModel;
const pending = {
  claimVerification: {
    schema: 'jovie-claim-verification/v1',
    status: 'pending_verification',
    requestedAt: '2026-01-02',
    spotifyArtistId: 'paper',
    reach: {},
  },
};
describe('visitor addresses', () => {
  it.each([
    ['public', profile, true],
    ['private', { ...profile, isPublic: false }, false],
    ['waiting', { ...profile, isPublic: false, settings: pending }, false],
    ['missing', null, false],
    [
      'reserved handle',
      { ...profile, usernameNormalized: PRIVATE_LAUNCH_FIXTURE.handle },
      false,
    ],
    [
      'reserved row',
      { ...profile, id: PRIVATE_LAUNCH_FIXTURE.profileId },
      false,
    ],
    ['unknown publication', { ...profile, isPublic: 'false' }, false],
  ] as const)('%s profile gates every release', (_, row, readable) => {
    const blocker = profileVisitorBlocker(row);
    expect(!blocker).toBe(readable);
    expect(!releaseVisitorBlocker(blocker, release, true)).toBe(readable);
    expect(releaseVisitorBlocker(blocker, release, false)).not.toBeNull();
  });
  it('uses the existing proof step only for a pending claim', () => {
    expect(
      profileVisitorBlocker({
        id: 'paper',
        handle: 'paper-satellites',
        published: false,
        settings: pending,
      })?.href
    ).toBe(CLAIM_STATUS_HREF);
    expect(
      profileVisitorBlocker({ ...profile, isPublic: false })?.href
    ).not.toBe(CLAIM_STATUS_HREF);
  });
  it.each([
    { status: 'draft' as const },
    { artworkUrl: ' ' },
    { deletedAt: '2026-01-01' },
    { providers: [] },
    { releaseDate: '2099-01-01' },
  ])('blocks unpublished catalog state %o', patch => {
    expect(
      releaseVisitorBlocker(null, { ...release, ...patch }, true)
    ).toMatchObject({
      href: '/app/library',
      message: expect.stringContaining('Page private'),
    });
  });
  it('names the missing approval instead of sending the artist in a circle', () => {
    expect(
      releaseVisitorBlocker(
        null,
        {
          ...release,
          libraryState: {
            approvalStatus: 'draft',
            profileVisibility: 'visible',
          },
        },
        false
      )?.message
    ).toBe('Page private. Needs approval');
  });
});
