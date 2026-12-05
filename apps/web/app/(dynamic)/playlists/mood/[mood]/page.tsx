import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MarketingContainer } from '@/components/marketing';
import { BASE_URL } from '@/constants/app';
import { db } from '@/lib/db';
import { joviePlaylists } from '@/lib/db/schema/playlists';
import { safeDecodeURIPathComponent } from '@/lib/utils/string-utils';
import { PlaylistGrid } from '../../_components/PlaylistGrid';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ mood: string }>;
}): Promise<Metadata> {
  const { mood } = await params;
  const decoded = safeDecodeURIPathComponent(mood);
  const title = `${decoded.charAt(0).toUpperCase() + decoded.slice(1)} Playlists`;

  return {
    title,
    description: `Curated ${decoded} playlists by Jovie. Music for every moment.`,
    alternates: { canonical: `${BASE_URL}/playlists/mood/${mood}` },
  };
}

async function getPlaylistsByMood(mood: string) {
  const decoded = safeDecodeURIPathComponent(mood);
  return db
    .select({
      slug: joviePlaylists.slug,
      title: joviePlaylists.title,
      coverImageUrl: joviePlaylists.coverImageUrl,
      trackCount: joviePlaylists.trackCount,
    })
    .from(joviePlaylists)
    .where(
      and(
        eq(joviePlaylists.status, 'published'),
        drizzleSql`${joviePlaylists.moodTags} @> ARRAY[${decoded}]::text[]`
      )
    )
    .orderBy(joviePlaylists.publishedAt);
}

export default async function MoodHubPage({
  params,
}: Readonly<{
  params: Promise<{ mood: string }>;
}>) {
  const { mood } = await params;
  const decoded = safeDecodeURIPathComponent(mood);
  const playlists = await getPlaylistsByMood(mood);
  // No published playlist carries this mood: a hub for any typed word would
  // be an empty, indexable page titled with that word.
  if (playlists.length === 0) notFound();

  return (
    <MarketingContainer width='page' className='py-16'>
      <nav className='mb-6 text-app text-white/40'>
        <Link href='/playlists' className='hover:text-white/60'>
          Playlists
        </Link>
        <span className='mx-2'>/</span>
        <span className='text-white/60'>
          {decoded.charAt(0).toUpperCase() + decoded.slice(1)}
        </span>
      </nav>

      <h1 className='text-5xl font-medium leading-none tracking-[-1.056px] text-(--color-text-tooltip)'>
        {decoded.charAt(0).toUpperCase() + decoded.slice(1)} Playlists
      </h1>

      <PlaylistGrid
        playlists={playlists}
        emptyMessage={
          <>
            No {decoded} playlists yet.{' '}
            <Link href='/playlists' className='text-white/60 hover:text-white'>
              Browse all
            </Link>
          </>
        }
      />
    </MarketingContainer>
  );
}
