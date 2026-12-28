import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  artistProofStage,
  withNewProofCode,
  withProofSent,
} from '@/lib/claim/artist-proof';
import { buildClaimVerificationRequest } from '@/lib/claim/claim-verification';

const h = vi.hoisted(() => ({
  userId: null as string | null,
  read: vi.fn(),
  profiles: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  db: { select: () => ({ from: () => ({ where: h.profiles }) }) },
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@/lib/auth/cached', () => ({
  getOptionalAuth: async () => ({ userId: h.userId }),
}));
vi.mock('@/lib/claim/artist-proof.server', () => ({
  readArtistProof: h.read,
}));
vi.mock('./status/actions', () => ({
  getProofCodeAction: vi.fn(),
  sendProofAction: vi.fn(),
}));
vi.mock('@/lib/cookies/banner-initial-visibility.server', () => ({
  resolveInitialCookieBannerVisible: async () => false,
}));
vi.mock('./ClaimArtistSearch', () => ({ ClaimArtistSearch: () => null }));

import { expectNoA11yViolations } from '@/tests/utils/a11y';
import ClaimPage from './page';

const CODE = 'jovie-verify-7KQ2M9XA';
const NOW = new Date();
const record = withNewProofCode(
  buildClaimVerificationRequest({
    spotifyArtistId: '06HL4z0CvFAxyc27GXpf02',
    artistName: 'Neon Harbor',
    reach: 3_200,
    paid: false,
    proofOnly: true,
    now: NOW,
  }),
  CODE,
  NOW
);
if (!record) throw new Error('no code');
const claimOf = (claim: typeof record) => ({
  profileId: 'p1',
  handle: 'neonharbor',
  record: claim,
  stage: artistProofStage(claim),
});

const open = async (query: Record<string, string>) =>
  render(await ClaimPage({ searchParams: Promise.resolve(query) }));

beforeEach(() => {
  h.userId = 'owner';
  h.profiles.mockReset().mockResolvedValue([]);
  h.read
    .mockReset()
    .mockImplementation(async (userId: string) =>
      userId === 'owner' ? claimOf(record) : null
    );
});

it('sends a signed-out visitor to sign in without reading a claim', async () => {
  h.userId = null;
  await expect(open({ state: 'status' })).rejects.toThrow(
    'redirect /signin?redirect_url=%2Fclaim%3Fstate%3Dstatus'
  );
  expect(h.read).not.toHaveBeenCalled();
});

it('shows the signed-in artist their own code', async () => {
  await open({ state: 'status' });
  expect(document.body).toHaveTextContent(CODE);
  await expectNoA11yViolations(document.body);
});

it('shows another account nothing, whatever the URL names', async () => {
  h.userId = 'someone-else';
  await open({
    state: 'status',
    profileId: 'p1',
    userId: 'owner',
    handle: 'neonharbor',
  });
  expect(h.read.mock.calls).toEqual([['someone-else']]);
  expect(
    screen.getByRole('heading', { name: 'Nothing to confirm' })
  ).toBeVisible();
  expect(document.body).not.toHaveTextContent(CODE);
});

it('offers a recheck for a held artist without issuing a proof code', async () => {
  h.read.mockResolvedValue(null);
  h.profiles.mockResolvedValue([
    { settings: { claimVerification: { ...record, reachUnknown: true } } },
  ]);
  await open({ state: 'status' });
  expect(
    screen.getByRole('heading', { name: 'Waiting for Spotify' })
  ).toBeVisible();
  expect(document.body).not.toHaveTextContent(CODE);
});
it('shows the same Spotify wait without disclosing a typed name', async () => {
  h.read.mockResolvedValue(null);
  h.profiles.mockResolvedValue([
    {
      settings: {
        claimNameHold: {
          name: 'Invented Finch',
          requestedAt: NOW.toISOString(),
        },
      },
    },
  ]);
  await open({ state: 'status' });
  expect(
    screen.getByRole('heading', { name: 'Waiting for Spotify' })
  ).toBeVisible();
  expect(document.body).not.toHaveTextContent('Invented Finch');
  expect(document.body).not.toHaveTextContent(CODE);
});
it('takes where the claim stands from the claim, never the URL', async () => {
  const sent = withProofSent(record, { code: CODE, place: 'x_bio', now: NOW });
  if (!sent) throw new Error('not sent');
  h.read.mockResolvedValue(claimOf(sent));
  await open({ state: 'status', stage: 'approved', status: 'verified' });
  expect(
    screen.getByRole('heading', { name: "We're checking it's you." })
  ).toBeVisible();
});

it.each(['already_claimed', 'already_subscribed', 'turned_down', 'approved'])(
  '?state=%s shows its card without reading any claim',
  async state => {
    await open({ state });
    expect(screen.queryByTestId('claim-status')).toBeNull();
    expect(h.read).not.toHaveBeenCalled();
  }
);
