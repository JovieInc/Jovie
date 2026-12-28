import { expect, it } from 'vitest';
import { buildClaimVerificationRequest } from '@/lib/claim/claim-verification';
import { streamPolicy } from '../streams';
import { liveCode, recipientAllowed, selectedArtist } from './recipient';

it('requires a page owner or artist selection, never an address alone', () => {
  const row = {
    profileId: 'profile',
    picked: null,
    email: 'owner@music-label.org',
    ua: null,
    optOut: false,
    suppressed: null,
  };
  expect(recipientAllowed(row)).toBe(true);
  for (const change of [
    { email: streamPolicy('founder').replyTo },
    { email: 'user@example.org' },
    { email: 'user+e2e@music-label.org' },
    { profileId: null },
    { ua: 'crawler' },
    { suppressed: new Date() },
    { optOut: true },
  ]) {
    expect(recipientAllowed({ ...row, ...change })).toBe(false);
  }
});
it('checks pending proof for the selected artist before linking', () => {
  const now = new Date();
  const artist = selectedArtist(null, {
    onboarding: { selectedSpotifyArtistId: 'picked' },
  });
  const claim = buildClaimVerificationRequest({
    spotifyArtistId: 'picked',
    artistName: null,
    reach: 5000,
    proofOnly: true,
    paid: false,
    proofCode: 'ABC123',
    now,
  });
  expect(liveCode(claim, artist, now)).toBe('ABC123');
  expect(liveCode(claim, 'another', now)).toBeNull();
  expect(
    liveCode({ ...claim, proofSentAt: now.toISOString() }, artist, now)
  ).toBeNull();
  expect(liveCode({ ...claim, status: 'verified' }, artist, now)).toBeNull();
  expect(liveCode(claim, artist, new Date(+now + 14 * 86400000))).toBeNull();
  expect(liveCode(null, artist, now)).toBeNull();
});
