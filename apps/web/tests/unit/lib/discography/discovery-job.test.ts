// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { expect, it, vi } from 'vitest';
import {
  processDiscoveryJob,
  queueDiscovery,
} from '@/lib/discography/discovery-job';
import { sweepUnderEnrichedProfilesForCron } from '@/lib/discography/re-enrich';

const state = vi.hoisted(() => ({
  db: null as unknown,
  client: null as unknown as PGlite,
  profile: crypto.randomUUID(),
  miss: crypto.randomUUID(),
}));
vi.mock('@/lib/db', () => ({
  get db() {
    return state.db;
  },
}));
vi.mock('@/lib/cache/releases', () => ({
  invalidateReleaseCaches: vi.fn(),
  invalidateSmartLinkContentCache: vi.fn(),
}));
vi.mock('@/lib/cron/kick-queue', () => ({ kickQueue: vi.fn() }));
vi.mock('@/lib/discography/queries', () => ({
  getReleaseById: async (id: string) => ({
    id,
    creatorProfileId: state.profile,
    totalTracks: 2,
    upc: id === state.miss ? null : '8804775083280',
    providerLinks: [],
  }),
  upsertProviderLink: async ({
    releaseId,
    providerId,
  }: {
    releaseId: string;
    providerId: string;
  }) =>
    state.client.query(
      'insert into provider_links(release_id,provider_id) values ($1,$2) on conflict do nothing',
      [releaseId, providerId]
    ),
}));
vi.mock('@/lib/discography/discovery-tracks', () => ({
  getDiscoveryTracksForRelease: async () => [],
}));
vi.mock('@/lib/dsp-enrichment/providers/apple-music', () => ({
  isAppleMusicAvailable: () => false,
}));
vi.mock('@/lib/music-resolver/catalog-upc-sources', () => ({
  deezerAlbumsByUpc: async (upc: string) => [
    { url: 'https://www.deezer.com/album/123', upc },
  ],
}));
it('resumes 130 queued imports after interruption and rotates a permanent miss', async () => {
  const client = new PGlite();
  state.client = client;
  state.db = drizzle(client);
  try {
    await client.exec(`
 create table ingestion_jobs(id uuid primary key default gen_random_uuid(),job_type text,payload jsonb,status text default 'pending',error text,attempts int default 0,run_at timestamp default now(),priority int,max_attempts int,next_run_at timestamp,dedup_key text,created_at timestamp default now(),updated_at timestamp default now());
 create unique index job_key on ingestion_jobs(dedup_key) where dedup_key is not null;
 create table creator_profiles(id uuid primary key,user_id uuid);
 create table discog_releases(id uuid primary key,creator_profile_id uuid,metadata jsonb,deleted_at timestamp);
 create table provider_links(release_id uuid,provider_id text,source_type text,owner_type text default 'release',metadata jsonb,unique(release_id,provider_id));
 insert into creator_profiles values ('${state.profile}',null);
 insert into discog_releases select gen_random_uuid(),'${state.profile}' from generate_series(1,129);
 insert into discog_releases values ('${state.miss}','${state.profile}');
 insert into provider_links select id,'spotify' from discog_releases;`);
    const ids = (
      await client.query<{ id: string }>('select id from discog_releases')
    ).rows;
    async function enqueue() {
      for (const { id } of ids) await queueDiscovery(id, state.profile, 'us');
    }
    async function drain(limit: number) {
      const { rows } = await client.query<{ payload: unknown; id: string }>(
        "select id,payload from ingestion_jobs where status='pending' limit $1",
        [limit]
      );
      for (const row of rows) {
        await processDiscoveryJob(row.payload);
        await client.query(
          "update ingestion_jobs set status='succeeded' where id=$1",
          [row.id]
        );
      }
      return rows.length;
    }
    await enqueue();
    expect(await drain(65)).toBe(65);
    await enqueue();
    expect(await drain(130)).toBe(65);
    expect(
      (await client.query('select * from provider_links')).rows
    ).toHaveLength(259);
    expect(
      (
        await client.query(
          "select * from discog_releases where metadata->>'discoveryCheckedAt' is not null"
        )
      ).rows
    ).toHaveLength(130);
    await client.exec(
      `insert into discog_releases values (gen_random_uuid(),'${state.profile}');insert into provider_links select id,'spotify' from discog_releases where metadata is null;`
    );
    // Imported from Apple Music first: still owed Spotify and Deezer.
    const appleFirst = crypto.randomUUID();
    const complete = crypto.randomUUID();
    await client.exec(`
 insert into discog_releases values ('${appleFirst}','${state.profile}','{}'),('${complete}','${state.profile}','{}');
 insert into provider_links values ('${appleFirst}','apple_music'),('${complete}','spotify'),('${complete}','apple_music'),('${complete}','deezer');`);
    await sweepUnderEnrichedProfilesForCron();
    const queued = await client.query<{ dedup_key: string }>(
      `select dedup_key from ingestion_jobs where status='pending'`
    );
    expect(queued.rows.map(row => row.dedup_key)).toContain(
      `release_discovery:${appleFirst}`
    );
    expect(queued.rows.map(row => row.dedup_key)).not.toContain(
      `release_discovery:${complete}`
    );
    expect(await drain(40)).toBe(2);
    expect(
      (await client.query('select * from provider_links')).rows
    ).toHaveLength(266);
  } finally {
    await client.close();
  }
}, 30000);
