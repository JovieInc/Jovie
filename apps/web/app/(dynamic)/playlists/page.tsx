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
  if (!env.DATABASE_URL) return [];
  try {
    return await db
      .select({
        slug: joviePlaylists.slug,
        title: joviePlaylists.title,
        coverImageUrl: joviePlaylists.coverImageUrl,
        trackCount: joviePlaylists.trackCount,
      })
      .from(joviePlaylists)
      .where(eq(joviePlaylists.status, 'published'))
      .orderBy(joviePlaylists.publishedAt);
  } catch {
    // Table may not exist yet on preview environments before migration runs
    return [];
  }
}

export default async function PlaylistsIndexPage() {
  const playlists = await getPublishedPlaylists();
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
