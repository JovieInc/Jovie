import { afterEach, describe, expect, it } from 'vitest';
import type { PresenceIdentitySubject } from './presence-identity';
import {
  applyPresencePhotoSync,
  canOfferPresencePhotoSync,
  derivePresencePhotoSyncPreview,
  readPresencePhotoSyncRecord,
  resetPresencePhotoSyncLedgerForTests,
  undoPresencePhotoSync,
} from './presence-photo-sync';

const youtube: PresenceIdentitySubject = {
  kind: 'social',
  platform: 'youtube',
  label: 'YouTube',
  handle: '@unmarkedpavement',
  url: 'https://youtube.com/@unmarkedpavement',
  monitoringState: 'active',
  lastObservedAt: '2026-07-01T00:00:00.000Z',
  identityPhoto: {
    url: 'https://cdn.example.com/platform.jpg',
    source: 'public_metadata',
    kind: 'profile',
    observedAt: '2026-07-01T00:00:00.000Z',
    freshness: 'current',
    verified: false,
  },
};

afterEach(() => {
  resetPresencePhotoSyncLedgerForTests();
});

describe('canOfferPresencePhotoSync', () => {
  it('allows confirmed external surfaces only', () => {
    expect(
      canOfferPresencePhotoSync({
        rowType: 'surface',
        kind: 'social',
        id: 'yt',
        qualificationStatus: 'qualified',
      })
    ).toBe(true);
    expect(
      canOfferPresencePhotoSync({
        rowType: 'surface',
        kind: 'social',
        id: 'yt',
        qualificationStatus: 'suggested',
      })
    ).toBe(false);
    expect(
      canOfferPresencePhotoSync({
        rowType: 'surface',
        kind: 'jovie',
        id: 'jovie',
        qualificationStatus: 'qualified',
      })
    ).toBe(false);
  });
});

describe('derivePresencePhotoSyncPreview', () => {
  it('marks missing, stale, mismatch, and matched states', () => {
    expect(
      derivePresencePhotoSyncPreview({
        row: youtube,
        artistName: 'Tim',
        artistAvatarUrl: null,
      }).exception
    ).toBe('missing');

    expect(
      derivePresencePhotoSyncPreview({
        row: youtube,
        artistName: 'Tim',
        artistAvatarUrl: 'https://cdn.jov.ie/tim.jpg',
        platformPhoto: {
          ...youtube.identityPhoto!,
          freshness: 'stale',
        },
      })
    ).toMatchObject({
      exception: 'stale',
      canApply: false,
      writeCapability: 'unsupported',
    });

    expect(
      derivePresencePhotoSyncPreview({
        row: youtube,
        artistName: 'Tim',
        artistAvatarUrl: 'https://cdn.jov.ie/tim.jpg',
      })
    ).toMatchObject({
      exception: 'mismatch',
      canApply: true,
      writeCapabilityLabel: 'Write unsupported',
    });

    expect(
      derivePresencePhotoSyncPreview({
        row: youtube,
        artistName: 'Tim',
        artistAvatarUrl: 'https://cdn.example.com/platform.jpg',
      }).exception
    ).toBeNull();
  });
});

describe('applyPresencePhotoSync persistence', () => {
  it('records Apply without claiming a destination write and survives reload reads', async () => {
    const applied = await applyPresencePhotoSync({
      profileId: 'profile-one',
      surfaceId: 'yt',
      platform: 'youtube',
      destinationLabel: 'YouTube · @unmarkedpavement',
      proposedPhotoUrl: 'https://cdn.jov.ie/tim.jpg',
      previousPhotoUrl: 'https://cdn.example.com/platform.jpg',
      delayMs: 0,
    });
    expect(applied).toMatchObject({
      ok: true,
      destinationWrite: 'not_attempted',
      record: {
        status: 'recorded',
        writeCapability: 'unsupported',
      },
    });
    expect(
      readPresencePhotoSyncRecord({
        profileId: 'profile-one',
        surfaceId: 'yt',
      })
    ).toMatchObject({
      proposedPhotoUrl: 'https://cdn.jov.ie/tim.jpg',
      status: 'recorded',
    });

    await expect(
      undoPresencePhotoSync({
        profileId: 'profile-one',
        surfaceId: 'yt',
        delayMs: 0,
      })
    ).resolves.toMatchObject({ ok: true });
    expect(
      readPresencePhotoSyncRecord({
        profileId: 'profile-one',
        surfaceId: 'yt',
      })
    ).toBeNull();
  });

  it('returns a retryable failure without mutating the ledger', async () => {
    const failed = await applyPresencePhotoSync({
      profileId: 'profile-one',
      surfaceId: 'yt',
      platform: 'youtube',
      destinationLabel: 'YouTube · @unmarkedpavement',
      proposedPhotoUrl: 'https://cdn.jov.ie/tim.jpg',
      previousPhotoUrl: null,
      delayMs: 0,
      fail: true,
    });
    expect(failed).toMatchObject({ ok: false, retryable: true });
    expect(
      readPresencePhotoSyncRecord({
        profileId: 'profile-one',
        surfaceId: 'yt',
      })
    ).toBeNull();
  });
});
