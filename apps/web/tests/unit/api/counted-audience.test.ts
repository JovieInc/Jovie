// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { sql as drizzleSql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { expect, it } from 'vitest';
import {
  deriveIntentLevel,
  resolveAudienceIntent,
} from '@/app/api/audience/lib/audience-utils';
import {
  audienceIntent,
  audienceTags,
  countedAudience,
} from '@/lib/db/queries/counted-audience';
import { audienceMembers } from '@/lib/db/schema/analytics';

it('keeps the same made-up audience in the list, daily chart, cities and funnel', async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`create table audience_members (id text, tags jsonb, type text default 'anonymous', visits int default 3, latest_actions jsonb default '[]', intent_level text default 'high', first_seen_at timestamp default '2026-01-01', last_seen_at timestamp default '2026-01-02', geo_city text default 'Exampleville');
 insert into audience_members (id,tags) values ('phone',null),('work','["unsure"]'),('vpn','["unsure"]'),('old-burst','[]'),('crawler','["bot"]'),('agent','["bot"]'),('probe','["bot"]');
 update audience_members set last_seen_at=first_seen_at where id='old-burst';`);
    const db = drizzle(pg);
    expect(
      await db.select({ id: audienceMembers.id }).from(audienceMembers)
    ).toHaveLength(7);
    const list = await db
      .select({
        id: audienceMembers.id,
        intent: audienceIntent(),
        tags: audienceTags(),
      })
      .from(audienceMembers)
      .where(countedAudience());
    expect(list.map(row => row.id).sort()).toEqual([
      'old-burst',
      'phone',
      'vpn',
      'work',
    ]);
    expect(
      list.filter(row => row.intent === 'high').map(row => row.id)
    ).toEqual(['phone']);
    expect(list.find(row => row.id === 'old-burst')?.tags).toContain('unsure');
    expect(resolveAudienceIntent(deriveIntentLevel(5, 3), ['unsure'])).toBe(
      'medium'
    );
    for (const group of [
      drizzleSql`date(first_seen_at)`,
      drizzleSql`geo_city`,
      drizzleSql`type`,
    ]) {
      const counts = await db
        .select({ people: drizzleSql<number>`count(*)::int` })
        .from(audienceMembers)
        .where(countedAudience())
        .groupBy(group);
      expect(counts).toEqual([{ people: 4 }]);
    }
  } finally {
    await pg.close();
  }
}, 15000);
