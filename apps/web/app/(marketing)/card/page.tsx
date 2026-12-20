import type { Metadata } from 'next';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { CARD_SEO } from '@/data/marketing/routeSeo';
import { JovieCardLanding } from './JovieCardLanding';

export const revalidate = false;

export const metadata: Metadata = buildMarketingMetadata(CARD_SEO);

export default function JovieCardPage() {
  return <JovieCardLanding />;
}
