import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  after: vi.fn(),
  loadProfiles: vi.fn(async () => new Map()),
}));

vi.mock('@jovie/ui', () => ({
  Button: (props: { children: unknown }) => props.children,
}));
vi.mock('@/lib/smart-link-mvp/artist-credits.server', () => ({
  loadCreditProfiles: mocks.loadProfiles,
  scheduleSmartLinkArtistCredits: mocks.after,
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('next/link', () => ({
  default: (props: { href: string; children: unknown }) => props,
}));
vi.mock('./actions', () => ({ claimCreditedArtist: vi.fn() }));
vi.mock('@/lib/smart-link-mvp/store', () => ({
  findSmartLinkPageByCode: mocks.find,
}));

describe('/l/[code]/claim', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.find.mockResolvedValue({
      code: 'abcd2345',
      title: 'Creep',
      artistName: 'Radiohead',
      providers: [
        {
          key: 'spotify',
          label: 'Spotify',
          url: 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r',
        },
      ],
      artistCredits: null,
      artistCreditsCheckedAt: null,
    });
    mocks.loadProfiles.mockResolvedValue(new Map());
  });

  it('404s when the code is invalid or missing', async () => {
    const page = await import('./page');
    await expect(
      page.default({ params: Promise.resolve({ code: 'nope' }) })
    ).rejects.toThrow('NOT_FOUND');

    for (const gone of [null, { code: 'abcd2345', providers: [] }]) {
      mocks.find.mockResolvedValueOnce(gone);
      await expect(
        page.default({ params: Promise.resolve({ code: 'abcd2345' }) })
      ).rejects.toThrow('NOT_FOUND');
    }
  });

  it('renders the unclaimed claim copy for a known link', async () => {
    const page = await import('./page');
    const rendered = await page.default({
      params: Promise.resolve({ code: 'abcd2345' }),
    });
    expect(rendered).toBeTruthy();
    expect(page.metadata).toMatchObject({
      title: 'Claim your artist profile',
      robots: { index: false, follow: false },
    });
  });

  it('sends each credited artist to their own verified claim route', async () => {
    mocks.find.mockResolvedValue({
      code: 'abcd2345',
      title: 'Creep',
      artistName: 'Radiohead',
      providers: [
        {
          key: 'spotify',
          label: 'Spotify',
          url: 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r',
        },
      ],
      artistCredits: [
        { name: 'Radiohead', spotifyId: '4Z8W4fKeB5YxbusRsdQVPb' },
        { name: 'Guest', spotifyId: '1Xyo4u8uXC1ZmMpatF05PJ' },
      ],
      artistCreditsCheckedAt: new Date(),
    });
    mocks.loadProfiles.mockResolvedValue(
      new Map([
        [
          '4Z8W4fKeB5YxbusRsdQVPb',
          { profileId: 'p1', handle: 'radiohead', isClaimed: false },
        ],
        [
          '1Xyo4u8uXC1ZmMpatF05PJ',
          { profileId: 'p2', handle: 'guest', isClaimed: true },
        ],
      ])
    );
    const page = await import('./page');
    const rendered = (await page.default({
      params: Promise.resolve({ code: 'abcd2345' }),
    })) as { props: Record<string, unknown> };
    expect(rendered.props.rows).toEqual([
      {
        name: 'Radiohead',
        spotifyId: '4Z8W4fKeB5YxbusRsdQVPb',
        profile: { profileId: 'p1', handle: 'radiohead', isClaimed: false },
      },
      {
        name: 'Guest',
        spotifyId: '1Xyo4u8uXC1ZmMpatF05PJ',
        profile: { profileId: 'p2', handle: 'guest', isClaimed: true },
      },
    ]);
    expect(mocks.after).not.toHaveBeenCalled();
  });
});
