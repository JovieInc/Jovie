import type { Metadata } from 'next';
import { routeDoor } from '@/lib/availability/doors';
import { requireDoor } from '@/lib/availability/server';
import { resolveArtist } from './artist';
import { ClaimWhyContent } from './ClaimWhyContent';

const title = 'Is this your page?';
const description =
  'We built it from public listings, like Spotify and Apple Music.';
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/claim/why' },
  robots: { index: true, follow: true },
};

export default async function ClaimWhyPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ profile?: string | string[] }> }>) {
  await requireDoor(routeDoor('/claim/why'));
  const artist = await resolveArtist((await searchParams).profile);
  return (
    <ClaimWhyContent artist={artist} title={title} description={description} />
  );
}
