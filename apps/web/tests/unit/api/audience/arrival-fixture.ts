import { PGlite } from '@electric-sql/pglite';
import { getTableColumns, getTableName } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import fc from 'fast-check';
import { NextRequest } from 'next/server';
import { expect, type Mock, vi } from 'vitest';
import { visitSummary } from '@/lib/audience/profile-visits';
import {
  audienceActions,
  audienceMembers,
  audienceSourceLinks,
  clickEvents,
  dailyProfileViews,
} from '@/lib/db/schema/analytics';
import type { AudienceAction } from '@/types';

// Exercise the actual Postgres writes and conflict targets without external
// services. Use text for enums and omit unrelated foreign keys.
async function arrivalFixture() {
  const client = new PGlite();
  const db = drizzle(client);
  for (const table of [
    audienceActions,
    audienceMembers,
    audienceSourceLinks,
    clickEvents,
    dailyProfileViews,
  ]) {
    const columns = Object.values(getTableColumns(table)).map(column => {
      if (column.name === 'id')
        return 'id uuid primary key default gen_random_uuid()';
      const type = column.enumValues ? 'text' : column.getSQLType();
      const fallback = column.default === 0 ? ' default 0' : '';
      return `"${column.name}" ${type}${fallback}`;
    });
    await client.exec(
      `create table "${getTableName(table)}" (${columns.join(',')})`
    );
  }
  await client.exec(`
    create unique index visitor on audience_members (creator_profile_id, fingerprint);
    create unique index daily on daily_profile_views (creator_profile_id, view_date);
  `);
  return { client, db };
}

export async function checkArrivalOrders({
  mockRecordAudienceEvent,
  mockDbSelect,
  mockWithSystemIngestionSession,
  afterScan,
}: {
  mockRecordAudienceEvent: Mock;
  mockDbSelect: Mock;
  mockWithSystemIngestionSession: Mock;
  afterScan: Promise<unknown>[];
}) {
  const { GET: scan } = await import('@/app/s/[code]/route');
  const { POST: trackClick } = await import('@/app/api/track/route');
  const { POST } = await import('@/app/api/audience/visit/route');
  const { client, db } = await arrivalFixture();
  const profileId = '123e4567-e89b-12d3-a456-426614174000';
  const actual = await vi.importActual<
    typeof import('@/lib/audience/record-audience-event')
  >('@/lib/audience/record-audience-event');
  mockRecordAudienceEvent.mockImplementation(actual.recordAudienceEvent);
  mockDbSelect.mockImplementation(() => ({
    from: () => ({
      where: () => ({
        limit: () => [
          {
            id: profileId,
            isPublic: true,
            creatorProfileId: profileId,
            destinationKind: 'profile',
            destinationUrl: 'https://example.com/artist123',
            code: 'test',
            utmParams: {},
            sourceType: 'qr',
          },
        ],
      }),
    }),
  }));
  mockWithSystemIngestionSession.mockImplementation(callback =>
    db.transaction(callback)
  );
  const headers = {
    'x-vercel-ip-country': 'US',
    'Content-Type': 'application/json',
  };
  const steps = [
    'visit',
    'profile',
    'song',
    'scan',
    'blocked',
    'retry',
    'second',
  ] as const;
  try {
    await fc.assert(
      fc.asyncProperty(
        fc.shuffledSubarray([...steps], { minLength: steps.length }),
        async order => {
          await client.exec(
            'truncate audience_members, audience_actions, click_events, daily_profile_views'
          );
          const arrivals = new Set<string>();
          for (const step of order) {
            if (step === 'scan') {
              const response = await scan(
                new NextRequest('https://example.com/s/test', { headers }),
                { params: Promise.resolve({ code: 'test' }) }
              );
              expect(response.status).toBe(302);
              await Promise.all(afterScan.splice(0));
            } else if (step === 'song' || step === 'profile') {
              const response = await trackClick(
                new NextRequest('https://example.com/api/track', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({
                    handle: 'artist123',
                    linkType: 'listen',
                    target: 'spotify',
                    context:
                      step === 'song'
                        ? { contentType: 'track', contentId: 'song' }
                        : undefined,
                  }),
                })
              );
              expect(response.status).toBe(200);
            } else {
              const arrivalId =
                step === 'second'
                  ? '323e4567-e89b-42d3-a456-426614174000'
                  : '223e4567-e89b-42d3-a456-426614174000';
              const response = await POST(
                new NextRequest('https://example.com/api/audience/visit', {
                  method: 'POST',
                  headers: {
                    ...headers,
                    'sec-gpc': step === 'blocked' ? '1' : '0',
                  },
                  body: JSON.stringify({ profileId, arrivalId }),
                })
              );
              expect(response.status).toBe(200);
              if (step !== 'blocked') arrivals.add(arrivalId);
            }
            const rows = await db
              .select({
                visits: audienceMembers.visits,
                latestActions: audienceMembers.latestActions,
              })
              .from(audienceMembers);
            expect(rows.length).toBeLessThanOrEqual(1);
            expect(rows[0]?.visits ?? 0).toBe(arrivals.size);
            for (const row of rows) {
              const summary = visitSummary({
                visits: row.visits,
                latestActions: row.latestActions as AudienceAction[],
              });
              expect(summary).not.toBe('0 visits');
              if (!arrivals.size && step === 'song')
                expect(summary).toBe('Opened a song link');
            }
            const views = await db.select().from(dailyProfileViews);
            expect(views[0]?.viewCount ?? 0).toBe(arrivals.size);
          }
          const actions = await db.select().from(audienceActions);
          expect(actions.map(a => a.eventType).sort()).toEqual([
            'content_checked_out',
            'content_checked_out',
            'profile_visited',
            'profile_visited',
            'source_scanned',
          ]);
        }
      ),
      {
        numRuns: 8,
        seed: 18189,
        examples: [
          [[...steps]],
          [[...steps].reverse()],
          [['song', 'profile', 'blocked', 'scan', 'visit', 'retry', 'second']],
        ],
      }
    );
  } finally {
    mockRecordAudienceEvent.mockResolvedValue(undefined);
    await client.close();
  }
}
