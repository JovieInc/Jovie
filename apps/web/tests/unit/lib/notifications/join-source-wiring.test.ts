import { PgDialect } from 'drizzle-orm/pg-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import './domain-fixtures';

const { joinSourceValues } = vi.hoisted(() => ({
  joinSourceValues: vi.fn(() => ({ sourceLinkId: 'link-from-lookup' })),
}));
vi.mock('@/lib/audience/join-source', () => ({ joinSourceValues }));

import { db } from '@/lib/db';
import { subscribeToNotifications } from '@/lib/notifications/client';
import { subscribeToNotificationsDomain } from '@/lib/notifications/domain';
import { fireSubscribeCAPIEvent } from '@/lib/tracking/fire-subscribe-event';

const mockedDb = db as unknown as Record<
  'limit' | 'values' | 'returning' | 'onConflictDoUpdate',
  ReturnType<typeof vi.fn>
>;
const artistId = '123e4567-e89b-12d3-a456-426614174000';
const releaseId = '223e4567-e89b-12d3-a456-426614174000';

beforeEach(() => {
  vi.clearAllMocks();
  mockedDb.limit.mockReset().mockResolvedValue([]);
  mockedDb.limit.mockResolvedValueOnce([
    { id: artistId, username: 'testartist', creatorIsPro: false },
  ]);
});
afterEach(() => vi.unstubAllGlobals());

describe('what brought a fan in, from the page to the row', () => {
  it('sends the link code from the page address with the sign-up', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ success: true })));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('location', { search: '?via=deep-abc123' });

    await subscribeToNotifications({
      artistId,
      channel: 'email',
      email: 'fan@example.com',
      source: 'release_page',
      sourceContext: { release_id: releaseId },
    } as Parameters<typeof subscribeToNotifications>[0]);

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).source_context).toEqual({
      release_id: releaseId,
      source_link_code: 'deep-abc123',
    });
  });

  it('saves the song and link on the row, and guards them on a repeat', async () => {
    const context = { release_id: releaseId, source_link_code: 'deep-abc123' };
    const result = await subscribeToNotificationsDomain({
      artist_id: artistId,
      email: 'fan@example.com',
      channel: 'email',
      source: 'release_page',
      source_context: context,
    });

    expect(result.status).toBe(200);
    expect(joinSourceValues).toHaveBeenCalledWith(artistId, context);
    expect(mockedDb.values).toHaveBeenCalledWith(
      expect.objectContaining({ sourceLinkId: 'link-from-lookup' })
    );
    const { set } = mockedDb.onConflictDoUpdate.mock.calls[0][0];
    for (const column of ['sourceObjectType', 'sourceObjectId', 'sourceLinkId'])
      expect(new PgDialect().sqlToQuery(set[column]).sql).toContain(
        'excluded.source_link_id IS NOT NULL'
      );
  });

  it('keeps the link code out of the address sent to an ad pixel', async () => {
    mockedDb.returning.mockResolvedValueOnce([
      { id: 'sub-1', confirmationKey: null, confirmedAt: new Date() },
    ]);
    await subscribeToNotificationsDomain(
      {
        artist_id: artistId,
        email: 'fan@example.com',
        channel: 'email',
        source: 'release_page',
      },
      {
        headers: new Headers({
          referer: 'https://jov.ie/testartist/deep?via=deep-abc123',
        }),
      }
    );

    expect(fireSubscribeCAPIEvent).toHaveBeenCalledWith(
      expect.objectContaining({ sourceUrl: 'https://jov.ie/testartist/deep' })
    );
  });
});
