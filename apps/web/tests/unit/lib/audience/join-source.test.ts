import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  audienceSourceLinks,
  notificationSubscriptions,
} from '@/lib/db/schema/analytics';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/lib/db', async () => ({
  ...(await vi.importActual<object>('@/lib/db')),
  get db() {
    return holder.db;
  },
}));

import { joinSourceValues } from '@/lib/audience/join-source';
import { buildSourceLinkCode } from '@/lib/audience/source-links';
import { linkJoins } from '@/lib/db/queries/analytics';
import { joinSourceOnConflict } from '@/lib/db/schema/notification-subscription-sql';

let client: PGlite;
let database: ReturnType<typeof drizzle>;

/** Three old songs, one tracked reply link each, plus another artist. */
const SONGS = ['never-say-a-word', 'the-deep-end', 'take-me-over'] as const;
type Song = (typeof SONGS)[number];
let artistId: string;
let otherArtistId: string;
const releaseIds = {} as Record<Song, string>;

beforeAll(async () => {
  client = new PGlite();
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries)
    await client.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  database = drizzle(client);
  holder.db = database;

  const profiles = await database
    .insert(creatorProfiles)
    .values(
      ['artist-one', 'artist-two'].map(username => ({
        creatorType: 'artist' as const,
        username,
        usernameNormalized: username,
      }))
    )
    .returning({ id: creatorProfiles.id });
  [artistId, otherArtistId] = profiles.map(row => row.id) as [string, string];
  for (const slug of SONGS) {
    const [release] = await database
      .insert(discogReleases)
      .values({ creatorProfileId: artistId, title: slug, slug })
      .returning({ id: discogReleases.id });
    releaseIds[slug] = release?.id ?? '';
    await database.insert(audienceSourceLinks).values({
      creatorProfileId: artistId,
      code: `r1-${slug}`,
      name: `Round 1, ${slug}`,
      sourceType: 'comment_reply',
      destinationKind: 'release',
      destinationId: releaseIds[slug],
      destinationUrl: `https://jov.ie/artist-one/${slug}`,
    });
  }
}, 180_000);

afterAll(async () => client?.close());

async function join(
  email: string,
  context: Record<string, unknown> | undefined,
  artist = artistId
) {
  await database
    .insert(notificationSubscriptions)
    .values({
      creatorProfileId: artist,
      channel: 'email',
      email,
      ...joinSourceValues(artist, context),
    })
    .onConflictDoUpdate({
      target: [
        notificationSubscriptions.creatorProfileId,
        notificationSubscriptions.email,
      ],
      set: joinSourceOnConflict(),
    });
  const [row] = await database
    .select()
    .from(notificationSubscriptions)
    .where(eq(notificationSubscriptions.email, email));
  return row;
}

const through = (song: Song) => ({
  release_id: releaseIds[song],
  source_link_code: `r1-${song}`,
});
const confirm = (email: string) =>
  database
    .update(notificationSubscriptions)
    .set({ confirmedAt: new Date() })
    .where(eq(notificationSubscriptions.email, email));

/** Fans on the list per link, keyed by the link's code. */
const countJoins = async () => {
  const joins = await linkJoins(artistId);
  const links = await database
    .select({ id: audienceSourceLinks.id, code: audienceSourceLinks.code })
    .from(audienceSourceLinks)
    .where(eq(audienceSourceLinks.creatorProfileId, artistId));
  return Object.fromEntries(
    links.map(link => [link.code, joins.get(link.id) ?? 0])
  );
};

describe('where a fan joined', () => {
  it('counts a simulated round per post, confirmed fans only', async () => {
    const plan = {
      'never-say-a-word': { joined: 9, confirmed: 6 },
      'the-deep-end': { joined: 12, confirmed: 11 },
      'take-me-over': { joined: 5, confirmed: 0 },
    } as const;
    for (const song of SONGS) {
      for (let fan = 0; fan < plan[song].joined; fan += 1) {
        const email = `${song}-${fan}@example.com`;
        await join(email, through(song));
        if (fan < plan[song].confirmed) await confirm(email);
      }
    }
    expect(await countJoins()).toEqual({
      'r1-never-say-a-word': 6,
      'r1-the-deep-end': 11,
      'r1-take-me-over': 0,
    });

    // Email one-click and text STOP keep the row and stamp unsubscribedAt.
    await database
      .update(notificationSubscriptions)
      .set({ unsubscribedAt: new Date() })
      .where(eq(notificationSubscriptions.email, 'the-deep-end-0@example.com'));
    expect((await countJoins())['r1-the-deep-end']).toBe(10);
    // Another artist sees none of them.
    expect(await linkJoins(otherArtistId)).toEqual(new Map());
  });

  it('accepts every code the link maker can build', async () => {
    const code = buildSourceLinkCode('Take_Me_Over round 1');
    const [link] = await database
      .insert(audienceSourceLinks)
      .values({
        creatorProfileId: artistId,
        code,
        name: 'Take_Me_Over round 1',
        sourceType: 'comment_reply',
        destinationKind: 'release',
        destinationId: releaseIds['take-me-over'],
        destinationUrl: 'https://jov.ie/artist-one/take-me-over',
      })
      .returning({ id: audienceSourceLinks.id });
    const row = await join('underscore@example.com', {
      source_link_code: code,
    });
    expect(row?.sourceLinkId).toBe(link?.id);
  });

  it('keeps song and link together when a fan comes back without the link', async () => {
    const first = await join('six@example.com', through('the-deep-end'));
    const direct = await join('six@example.com', {
      release_id: releaseIds['take-me-over'],
    });
    expect(direct?.sourceObjectId).toBe(releaseIds['the-deep-end']);
    expect(direct?.sourceLinkId).toBe(first?.sourceLinkId);
  });

  it('saves the song and the link', async () => {
    const row = await join('one@example.com', through('the-deep-end'));
    expect(row?.sourceObjectType).toBe('release');
    expect(row?.sourceObjectId).toBe(releaseIds['the-deep-end']);
    expect(row?.sourceLinkId).toBeTruthy();
  });

  it('takes the newest link until the fan confirms, then keeps it', async () => {
    await join('two@example.com', through('never-say-a-word'));
    const moved = await join('two@example.com', through('the-deep-end'));
    expect(moved?.sourceObjectId).toBe(releaseIds['the-deep-end']);
    const plain = await join('two@example.com', undefined);
    expect(plain?.sourceObjectId).toBe(releaseIds['the-deep-end']);
    await confirm('two@example.com');
    const kept = await join('two@example.com', through('take-me-over'));
    expect(kept?.sourceObjectId).toBe(releaseIds['the-deep-end']);
    expect(kept?.sourceLinkId).toBe(moved?.sourceLinkId);
  });

  it('never lets a later post claim a fan who already joined', async () => {
    await join('three@example.com', undefined);
    await confirm('three@example.com');
    const row = await join('three@example.com', through('the-deep-end'));
    expect(row?.sourceLinkId).toBeNull();
    expect(row?.sourceObjectId).toBeNull();
  });

  it('still signs up a fan with unknown, foreign or broken values', async () => {
    const broken = await join('four@example.com', {
      release_id: 'demo-release',
      source_link_code: "x' or 1=1",
    });
    expect(broken).toMatchObject({ sourceObjectId: null, sourceLinkId: null });
    const foreign = await join(
      'five@example.com',
      through('the-deep-end'),
      otherArtistId
    );
    expect(foreign).toMatchObject({
      creatorProfileId: otherArtistId,
      sourceObjectId: null,
      sourceLinkId: null,
    });
  });
});
