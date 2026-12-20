import type { Metadata } from 'next';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { YOUTUBE_THUMBNAILS_SEO } from '@/data/marketing/routeSeo';
import { YoutubeThumbnailsLanding } from './YoutubeThumbnailsLanding';
import './youtube-thumbnails.css';

export const revalidate = false;

export const metadata: Metadata = buildMarketingMetadata(
  YOUTUBE_THUMBNAILS_SEO
);

export default function YoutubeThumbnailsPage() {
  return <YoutubeThumbnailsLanding />;
}
