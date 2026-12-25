import { PGlite } from '@electric-sql/pglite';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '../notifications/domain-fixtures';

import { db } from '@/lib/db';
import { newConfirmationKey } from '@/lib/email/subscribe-confirm-token';
import { subscribeToNotificationsDomain } from '@/lib/notifications/domain';

const mockedDb = db as unknown as {
  limit: ReturnType<typeof vi.fn>;
  execute: ReturnType<typeof vi.fn>;
  returning: ReturnType<typeof vi.fn>;
};

describe('pending email audience', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(mockedDb.limit).mockReset().mockResolvedValue([]);
    vi.mocked(mockedDb.execute).mockReset().mockResolvedValue(undefined);
  });

  describe('subscribeToNotificationsDomain', () => {
    it('preserves different fans on one browser and deduplicates the same fan across browsers', async () => {
      const client = new PGlite();
      try {
        await client.exec(`CREATE TABLE audience_members (
          id serial primary key, creator_profile_id uuid, fingerprint text, type text,
          display_name text, email text, phone text, visits int,
          attribution_source text, intent_level text, tags jsonb,
          last_seen_at timestamp, updated_at timestamp,
          unique (creator_profile_id, fingerprint)
        )`);
        const dialect = new PgDialect();
        const submit = async (name: string, browser: string) => {
          const id = '123e4567-e89b-12d3-a456-426614174000';
          mockedDb.limit.mockResolvedValueOnce([
            { id, username: 'testartist', creatorIsPro: false },
          ]);
          mockedDb.returning.mockResolvedValueOnce([
            {
              id: name,
              confirmationKey: newConfirmationKey(),
              confirmedAt: null,
            },
          ]);
          mockedDb.execute.mockImplementationOnce(async statement => {
            const query = dialect.sqlToQuery(statement);
            return client.query(query.sql, query.params);
          });
          const result = await subscribeToNotificationsDomain(
            {
              artist_id: id,
              email: [name, 'example.com'].join('@'),
              channel: 'email',
              source: 'profile_inline',
            },
            { headers: new Headers({ 'user-agent': browser }) }
          );
          expect(result.status).toBe(200);
        };
        await submit('one', 'first');
        await submit('two', 'first');
        await submit('one', 'second');
        const members = await client.query(
          `SELECT type, visits FROM audience_members`
        );
        expect(members.rows).toEqual([
          { type: 'email', visits: 0 },
          { type: 'email', visits: 0 },
        ]);
      } finally {
        await client.close();
      }
    });

    it.each([false, true])(
      'lists a pending fan before alert sync (Pro: %s)',
      async creatorIsPro => {
        const { syncAudienceAlertState } = await import(
          '@/lib/notifications/audience-alert-state'
        );
        const id = '123e4567-e89b-12d3-a456-426614174000';
        mockedDb.limit.mockResolvedValueOnce([
          { id, username: 'testartist', creatorIsPro },
        ]);
        const result = await subscribeToNotificationsDomain({
          artist_id: id,
          email: 'fan@example.com',
          channel: 'email',
          source: 'profile_inline',
        });
        expect(result.body).toMatchObject({
          success: true,
          pendingConfirmation: true,
        });
        expect(result.audienceIdentified).toBe(creatorIsPro);
        expect(mockedDb.execute).toHaveBeenCalledBefore(
          vi.mocked(syncAudienceAlertState)
        );
      }
    );
  });
});
