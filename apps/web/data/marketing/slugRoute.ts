import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';
import {
  buildMarketingMetadata,
  type MarketingSeoRecord,
} from './marketingMetadata';

interface SlugMarketingEntry {
  readonly slug: string;
  readonly title: string;
}

interface SlugMarketingRouteConfig<Entry extends SlugMarketingEntry> {
  readonly basePath: `/${string}`;
  readonly getEntry: (slug: string) => Entry | undefined;
  readonly getSlugs: () => string[];
  readonly seo: (entry: Entry) => MarketingSeoRecord;
}

export interface SlugMarketingRouteProps {
  readonly params: Promise<{ slug: string }>;
}

/**
 * One scaffold for slug-keyed marketing article routes (/alternatives/[slug],
 * /compare/[slug]): static params, metadata, entry lookup and breadcrumb trail.
 */
export function defineSlugMarketingRoute<Entry extends SlugMarketingEntry>(
  config: SlugMarketingRouteConfig<Entry>
) {
  return {
    async generateStaticParams() {
      return config.getSlugs().map(slug => ({ slug }));
    },
    async generateMetadata({
      params,
    }: SlugMarketingRouteProps): Promise<Metadata> {
      const { slug } = await params;
      const entry = config.getEntry(slug);
      if (!entry) return NOT_FOUND_METADATA;
      return buildMarketingMetadata(config.seo(entry));
    },
    async resolve({ params }: SlugMarketingRouteProps): Promise<Entry> {
      const { slug } = await params;
      const entry = config.getEntry(slug);
      if (!entry) notFound();
      return entry;
    },
    breadcrumbTrail(entry: Entry) {
      return [
        { name: APP_NAME, url: BASE_URL },
        { name: 'Blog', url: `${BASE_URL}/blog` },
        {
          name: entry.title,
          url: `${BASE_URL}${config.basePath}/${entry.slug}`,
        },
      ];
    },
  };
}
