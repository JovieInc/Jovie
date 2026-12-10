import { Children, isValidElement, type ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  buildClaimVerificationRequest,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { ArtistProfileContent } from './ArtistProfileContent';
import SettingsProfilePage from './page';

const { auth, access, routeContext } = vi.hoisted(() => ({
  auth: vi.fn(),
  access: vi.fn(),
  routeContext: vi.fn(),
}));

vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: auth }));
vi.mock('@/lib/auth/profile-access', () => ({ getExactProfileAccess: access }));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (run: (tx: object) => Promise<unknown>) => run({}),
}));
vi.mock('../../app-shell-route-context', () => ({
  loadAppShellRouteContext: routeContext,
}));
vi.mock('../../dashboard/actions', () => ({
  getProfileSocialLinks: async () => [],
}));
vi.mock('@/lib/artist-rules/store', () => ({
  listArtistRulesForProfile: async () => [],
}));
vi.mock('./ArtistProfileContent', () => ({
  ArtistProfileContent: () => null,
}));

const profileId = '19b41cb7-0593-41b4-8377-dd504abbe688';

async function readPublicationProfileId() {
  const result = await SettingsProfilePage({
    searchParams: Promise.resolve({}),
  });
  if (!isValidElement<{ children: ReactNode }>(result))
    throw new Error('Expected the settings page');
  const editor = Children.toArray(result.props.children).find(
    child =>
      isValidElement<{ publicationProfileId?: string }>(child) &&
      child.type === ArtistProfileContent
  );
  if (!isValidElement<{ publicationProfileId?: string }>(editor))
    throw new Error('Expected the profile editor');
  return editor.props.publicationProfileId;
}

beforeEach(() => {
  vi.resetAllMocks();
  routeContext.mockResolvedValue({
    ok: true,
    userId: 'signed-in',
    dashboardData: {
      selectedProfile: { id: profileId, username: 'avery-stone' },
    },
  });
});

it.each([
  { owner: 'signed-in', actor: null, authorized: true },
  { owner: 'other-owner', actor: null, authorized: false },
  { owner: 'signed-in', actor: 'staff', authorized: false },
])(
  'allows only the signed-in owner: %j',
  async ({ owner, actor, authorized }) => {
    auth.mockResolvedValue({ userId: 'signed-in', actorUserId: actor });
    access.mockResolvedValue({ ok: true, profileId, ownerUserId: owner });

    expect(await readPublicationProfileId()).toBe(
      authorized ? profileId : undefined
    );

    if (actor) {
      expect(access).not.toHaveBeenCalled();
    } else {
      expect(access).toHaveBeenCalledExactlyOnceWith(
        {},
        'signed-in',
        profileId
      );
    }
  }
);

it.each(['pending_verification', 'disputed'] as const)(
  'keeps %s claim controls under the existing hold',
  async status => {
    auth.mockResolvedValue({ userId: 'signed-in' });
    const record = buildClaimVerificationRequest({
      spotifyArtistId: '06HL4z0CvFAxyc27GXpf02',
      artistName: 'Avery Stone',
      reach: 3200,
      paid: false,
      proofOnly: true,
      now: new Date('2026-01-01T00:00:00Z'),
    });
    routeContext.mockResolvedValue({
      ok: true,
      userId: 'signed-in',
      dashboardData: {
        selectedProfile: {
          id: profileId,
          username: 'avery-stone',
          settings: withClaimVerification({}, { ...record, status }),
        },
      },
    });

    expect(await readPublicationProfileId()).toBeUndefined();
    expect(access).not.toHaveBeenCalled();
  }
);
