import { describe, expect, it } from 'vitest';
import { getStartRouteRedirect } from '@/lib/auth/access-route-redirect';
import { resolveCanonicalState } from '@/lib/auth/canonical-user-state';
import { isProfileComplete } from '@/lib/auth/profile-completeness';
import {
  buildClaimVerificationRequest,
  isProofBlockingPublication,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import type { CreatorProfile } from '@/lib/db/schema/profiles';
import type { ServerDashboardData } from './actions/dashboard-data';
import { projectDashboardShellData } from './dashboard-shell-data';

/** The row a self-serve artist has until they prove the artist is theirs. */
const waitingOnProof = {
  id: 'profile-1',
  username: 'new-artist',
  usernameNormalized: 'new-artist',
  displayName: 'New Artist',
  isPublic: false,
  ownerPublicationChoice: null,
  onboardingCompletedAt: new Date('2026-12-20T00:00:00.000Z'),
  settings: withClaimVerification(
    {},
    buildClaimVerificationRequest({
      spotifyArtistId: 'artist-1',
      artistName: 'New Artist',
      reach: 900,
      paid: false,
      proofOnly: true,
      proofCode: 'code',
      now: new Date('2026-12-20T00:00:00.000Z'),
    })
  ),
} as unknown as CreatorProfile;

const shellProfile = (profile: CreatorProfile) => {
  const { selectedProfile } = projectDashboardShellData({
    user: null,
    creatorProfiles: [profile],
    selectedProfile: profile,
  } as unknown as ServerDashboardData);
  if (!selectedProfile) throw new Error('profile was dropped');
  return selectedProfile;
};

describe('dashboard shell data', () => {
  it('gives the browser the same answer as the server for an artist waiting on proof', () => {
    const state = resolveCanonicalState({
      isAuthenticated: true,
      hasDbUser: true,
      userStatus: 'active',
      deletedAt: null,
      waitlistEntryId: null,
      waitlistGateEnabled: true,
      profile: {
        ...waitingOnProof,
        proofPending: isProofBlockingPublication(waitingOnProof.settings),
      },
    } as unknown as Parameters<typeof resolveCanonicalState>[0]);

    // /start sends this account to the dashboard, so the dashboard must keep
    // it: ProfileCompletionRedirect sends an incomplete profile to /start.
    expect(getStartRouteRedirect(state)).toBe('/app');
    expect(isProfileComplete(shellProfile(waitingOnProof))).toBe(true);
  });

  it('still reports an ordinary private page as unfinished', () => {
    expect(
      isProfileComplete(shellProfile({ ...waitingOnProof, settings: {} }))
    ).toBe(false);
  });
});
