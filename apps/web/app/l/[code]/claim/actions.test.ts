import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  claim: vi.fn(),
  limit: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({
  redirect: (href: string) => {
    throw new Error(`REDIRECT ${href}`);
  },
}));
vi.mock('@/lib/rate-limit', () => ({
  allowIfRateLimitBackendDegraded: (result: unknown) => result,
  claimTokenAccessLimiter: { limit: mocks.limit },
}));
vi.mock('@/lib/smart-link-mvp/store', () => ({
  findSmartLinkPageByCode: mocks.find,
}));
vi.mock('@/lib/smart-link-mvp/artist-credits.server', () => ({
  claimCreditedArtistProfile: mocks.claim,
}));

import { claimCreditedArtist } from './actions';

const ARTIST = '4Z8W4fKeB5YxbusRsdQVPb';
const credit = { spotifyId: ARTIST, name: 'Radiohead' };
const link = { providers: [{ key: 'spotify' }], artistCredits: [credit] };

function press(spotifyId = ARTIST) {
  const form = new FormData();
  form.set('code', 'abcd2345');
  form.set('spotifyId', spotifyId);
  return claimCreditedArtist(form);
}

describe('claimCreditedArtist', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.limit.mockResolvedValue({ success: true });
    mocks.find.mockResolvedValue(link);
    mocks.claim.mockResolvedValue('radiohead');
  });

  it('puts up the credited artist’s profile and opens its claim', async () => {
    await expect(press()).rejects.toThrow(/REDIRECT .*radiohead/);
    expect(mocks.claim).toHaveBeenCalledWith('abcd2345', credit);
  });

  it('creates nothing for an artist the link does not credit', async () => {
    await expect(press('0000000000000000000000')).rejects.toThrow(
      'REDIRECT /l/abcd2345/claim?claim=failed'
    );
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it('creates nothing from a link that was taken down', async () => {
    mocks.find.mockResolvedValue({ ...link, providers: [] });
    await expect(press()).rejects.toThrow('claim=failed');
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it('creates nothing past the rate limit or from a broken form', async () => {
    mocks.limit.mockResolvedValue({ success: false });
    await expect(press()).rejects.toThrow('claim=failed');
    await expect(press('nope')).rejects.toThrow('REDIRECT /');
    expect(mocks.claim).not.toHaveBeenCalled();
  });
});
