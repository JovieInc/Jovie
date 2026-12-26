import { eq } from 'drizzle-orm';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MarketingContainer } from '@/components/marketing';
import { BASE_URL } from '@/constants/app';
import { db } from '@/lib/db';
import { joviePlaylists } from '@/lib/db/schema/playlists';
import { env } from '@/lib/env-server';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';
import { PlaylistGrid } from './_components/PlaylistGrid';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Curated Music Playlists',
  description:
    'Hyper-specific, expertly curated playlists for every mood and moment. Featuring independent artists.',
  alternates: { canonical: `${BASE_URL}/playlists` },
  // Unlinked music-only stub with no published playlists: keep it out of the
  // index until it is removed or rebuilt as a creator-collections hub (JOV-7602).
  robots: NOINDEX_ROBOTS,
  openGraph: {
    title: 'Curated Music Playlists — Jovie',
    description:
      'Hyper-specific, expertly curated playlists for every mood and moment.',
    url: `${BASE_URL}/playlists`,
    type: 'website',
  },
};

async function getPublishedPlaylists() {
  // Screenshot builds use an empty catalog without a database server.
  if (!env.DATABASE_URL || env.DATABASE_URL === 'postgresql://localhost/noop') {
    return [];
  }
  return db
    .select({
      slug: joviePlaylists.slug,
      title: joviePlaylists.title,
      coverImageUrl: joviePlaylists.coverImageUrl,
      trackCount: joviePlaylists.trackCount,
    })
    .from(joviePlaylists)
    .where(eq(joviePlaylists.status, 'published'))
    .orderBy(joviePlaylists.publishedAt);
}

export default async function PlaylistsIndexPage() {
  const playlists = await getPublishedPlaylists().catch(error => {
    // Static builds can have a placeholder connection. At runtime let ISR
    // retain the last successful page instead of caching an outage as a 404.
    if (process.env.NEXT_PHASE === 'phase-production-build') return [];
    throw error;
  });
  if (playlists.length === 0) notFound();

  return (
    <MarketingContainer width='page' className='py-16'>
      <h1 className='text-5xl font-medium leading-none tracking-[-1.056px] text-(--color-text-tooltip)'>
        Playlists
      </h1>
      <p className='mt-4 text-mid font-normal leading-[1.6] tracking-[-0.165px] text-white/60'>
        Hyper-specific. Expertly curated. Featuring independent artists.
      </p>

      <PlaylistGrid playlists={playlists} emptyMessage={null} />
    </MarketingContainer>
  );
}
