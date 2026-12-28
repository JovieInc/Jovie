import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BASE_URL } from '@/constants/domains';
import { socialLinks, wrappedLinks } from '@/lib/db/schema/links';
import { getWrappedLink } from '@/lib/services/link-wrapping';
import { checkWebsite, saveWebsite } from '@/lib/services/social-links/website';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  limit: vi.fn(),
  fetch: vi.fn(),
  select: vi.fn(),
  values: vi.fn(),
  insert: vi.fn(),
  invalidate: vi.fn(),
  execute: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ db: { select: mocks.select } }));
vi.mock('@/lib/rate-limit', () => ({
  dashboardLinksLimiter: { limit: mocks.limit },
  getClientIP: () => null,
}));
vi.mock('@/lib/services/link-safety', () => ({ fetchSafeLink: mocks.fetch }));
vi.mock('@/lib/cache', () => ({
  invalidateSocialLinksCache: mocks.invalidate,
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'owner' }),
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSession: vi.fn(),
  withDbSessionTx: (callback: (value: typeof tx) => unknown) => callback(tx),
}));
vi.mock('@/lib/utils/url-encryption.server', () => ({
  encryptUrlRawKey: () => ({ v: 1, iv: 'fixture', authTag: 'fixture' }),
  decryptUrlRawKey: () => 'https://billets.example/show',
}));
const tx = {
  execute: mocks.execute,
  select: mocks.select,
  insert: mocks.insert,
} as unknown as Parameters<typeof saveWebsite>[0];
const url = 'https://tickets.example/buy';
const query = (rows: unknown[]) => ({
  from: () => ({ where: () => ({ limit: async () => rows }) }),
});

const pageId = '167627d2-54eb-4fe8-bffb-70a8c651d8bf';
const owned = query([
  { id: pageId, internalUserId: 'owner', usernameNormalized: 'luneauxpins' },
]);
function confirm(reconcile = false) {
  return POST(
    new Request('https://app.example/api/chat/confirm-link', {
      method: 'POST',
      body: JSON.stringify({
        profileId: pageId,
        url,
        normalizedUrl: url,
        platform: 'website',
        displayText: 'Billets',
        requestId: 'request-1',
        reconcile,
      }),
    })
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.limit.mockResolvedValue({ success: true });
  mocks.select.mockReturnValue(query([]));
  mocks.insert.mockReturnValue({ values: mocks.values });
});

describe('website confirmation', () => {
  it('issues one durable receipt, invalidates the right artist and reconciles without a second fetch or write', async () => {
    mocks.select.mockReturnValueOnce(owned).mockReturnValueOnce(owned);
    mocks.fetch.mockResolvedValue({ ok: true, status: 200, finalUrl: url });
    const response = await confirm();
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({
      success: true,
      publicUrl: mocks.values.mock.calls[1][0].url,
      receipt: {
        scopeId: pageId,
        objectId: result.linkId,
        durability: 'remote',
      },
    });
    expect(mocks.invalidate).toHaveBeenCalledWith(pageId, 'luneauxpins');
    const audit = mocks.values.mock.calls[2][0];
    expect(JSON.stringify(audit)).not.toContain(url);
    mocks.select.mockReturnValueOnce(owned).mockReturnValueOnce(query([audit]));
    expect(await (await confirm(true)).json()).toEqual({
      ...result,
      replayed: true,
    });
    expect(mocks.fetch).toHaveBeenCalledOnce();
    expect(mocks.insert).toHaveBeenCalledTimes(3);
  });

  it('returns the refusal reason instead of acknowledging a failed check', async () => {
    mocks.select.mockReturnValueOnce(owned).mockReturnValueOnce(owned);
    mocks.fetch.mockResolvedValue({ ok: false, reason: 'Not safe.' });
    const response = await confirm();
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: 'Not safe.' });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });

  it('does not check or publish for an unowned same-name page or exhausted account', async () => {
    expect(await checkWebsite('manager', 'second-page', url)).toHaveProperty(
      'error'
    );
    mocks.limit.mockResolvedValue({ success: false });
    expect(await checkWebsite('owner', 'first-page', url)).toHaveProperty(
      'error'
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each([
    { ok: false, reason: 'private' },
    { ok: true, status: 404 },
  ])('keeps failed links off the page', async result => {
    mocks.select.mockReturnValueOnce(query([{ id: 'first-page' }]));
    mocks.fetch.mockResolvedValue(result);
    const checked = await checkWebsite('owner', 'first-page', url);
    expect(
      await saveWebsite(tx, 'owner', 'first-page', 'Billets', checked)
    ).toHaveProperty('error');
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('binds the final destination and page row to the same id; removal disables both click routes', async () => {
    mocks.select.mockReturnValueOnce(query([{ id: 'first-page' }]));
    mocks.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      finalUrl: 'https://billets.example/show',
    });
    const checked = await checkWebsite('owner', 'first-page', url);
    const result = await saveWebsite(
      tx,
      'owner',
      'first-page',
      'Billets',
      checked
    );
    if ('error' in result) throw new Error(result.error);
    expect(mocks.insert.mock.calls).toEqual([[wrappedLinks], [socialLinks]]);
    const [wrapper, link] = mocks.values.mock.calls.map(([row]) => row);
    expect(wrapper.domain).toBe('billets.example');
    expect(link).toMatchObject({
      id: wrapper.id,
      displayText: 'Billets',
      creatorProfileId: 'first-page',
      url: `${BASE_URL}/out/${wrapper.shortId}`,
    });
    mocks.select
      .mockReturnValueOnce(
        query([{ ...wrapper, createdAt: new Date('2026-12-25') }])
      )
      .mockReturnValueOnce(query([link]));
    expect(await getWrappedLink(wrapper.shortId)).toMatchObject({
      originalUrl: 'https://billets.example/show',
    });
    mocks.select.mockReturnValueOnce(query([wrapper]));
    expect(await getWrappedLink(wrapper.shortId)).toBeNull();
  });
});
