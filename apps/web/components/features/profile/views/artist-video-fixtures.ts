import type { ArtistVideo } from '@/lib/youtube-library/artist-video';

const titles = [
  'Ferry Lights',
  'ليلة على شاطئ البحر',
  '夜の港で聴く音楽',
  'A recording from the last ferry across the bay on the longest night of winter',
];

export function sampleVideos(count: number): ArtistVideo[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `sea${String(index).padStart(8, '0')}`,
    title: titles[index % titles.length],
    thumbnail: '/images/demo/artwork-video.jpg',
    durationSeconds: index === 1 ? 3723 : 185,
    publishedAt: '2026-12-07T08:00:00Z',
  }));
}
