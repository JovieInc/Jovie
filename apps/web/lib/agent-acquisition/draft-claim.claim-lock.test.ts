/**
 * claimAgentDraft takes the Spotify identity lock and then the per-user claim
 * lock before its ownership read, in the same order as every claim path
 * (per-user claim lock, TLA-ts claim model).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  claim,
  draftRow,
  fakeDb,
  mocks,
  resetDraftClaimMocks,
  spotifyId,
} from './draft-claim.test-utils';

beforeEach(() => {
  resetDraftClaimMocks();
});

describe('claimAgentDraft claim locks', () => {
  it('serializes claims per user (after the Spotify identity lock) before the ownership read', async () => {
    const row = draftRow();
    mocks.selects = [[row], [], [], [], [], [{ id: 'spotify' }]];
    mocks.order = [];
    mocks.lockSpotify.mockImplementation(async () => {
      mocks.order.push('lock-spotify');
    });
    mocks.lockUser.mockImplementation(async () => {
      mocks.order.push('lock-user');
    });
    mocks.handle.mockImplementation(async (_tx: unknown, base: string) => {
      mocks.order.push('choose-handle');
      return base;
    });
    await claim(row);
    expect(mocks.lockSpotify).toHaveBeenCalledWith(fakeDb, spotifyId);
    expect(mocks.lockUser).toHaveBeenCalledWith(fakeDb, 'user-1');
    // Both locks are held before the in-transaction ownership read, which
    // runs before the handle is chosen; lock order matches every claim path.
    expect(mocks.order.slice(0, 3)).toEqual([
      'lock-spotify',
      'lock-user',
      'choose-handle',
    ]);
  });
});
