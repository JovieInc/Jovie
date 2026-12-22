import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Metadata } from 'next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAlternative, getAlternativeSlugs } from '@/content/alternatives';
import { getComparison, getComparisonSlugs } from '@/content/comparisons';
import {
  buildMarketingMetadata,
  type MarketingSeoRecord,
} from '@/data/marketing/marketingMetadata';
import {
  alternativeSeo,
  CARD_SEO,
  COMMAND_PALETTE_SEO,
  comparisonSeo,
  DEVELOPERS_SEO,
  DSP_LINKS_SEO,
  ISRC_SEO,
  LINK_ANALYTICS_SEO,
  PRE_SAVE_SEO,
  PRODUCT_SEO,
  RELEASE_SCHEDULING_SEO,
  UTM_LINKS_SEO,
  VALUES_SEO,
  YOUTUBE_THUMBNAILS_SEO,
} from '@/data/marketing/routeSeo';

/**
 * Marketing routes whose Next metadata moved onto the shared builder
 * (JOV-17663). tests/fixtures/marketing/marketing-route-metadata.json holds
 * the metadata each route rendered before the move, so the builder has to
 * reproduce it exactly.
 */

type GenerateMetadata = (props: {
  params: Promise<Record<string, string>>;
}) => Promise<Metadata> | Metadata;

type MetadataModule = {
  readonly metadata?: Metadata;
  readonly generateMetadata?: unknown;
};

interface MarketingMetadataRoute {
  readonly id: string;
  readonly load: () => Promise<MetadataModule>;
  readonly params?: Record<string, string>;
}

const staticRoute = (
  id: string,
  load: () => Promise<MetadataModule>
): MarketingMetadataRoute => ({ id, load });

const MARKETING_METADATA_STATIC_ROUTES: readonly MarketingMetadataRoute[] = [
  staticRoute('product', () => import('./product/page')),
  staticRoute(
    'product-command-palette',
    () => import('./product/command-palette/page')
  ),
  staticRoute('product-dsp-links', () => import('./product/dsp-links/page')),
  staticRoute('product-isrc', () => import('./product/isrc/page')),
  staticRoute(
    'product-link-analytics',
    () => import('./product/link-analytics/page')
  ),
  staticRoute('product-pre-save', () => import('./product/pre-save/page')),
  staticRoute(
    'product-release-scheduling',
    () => import('./product/release-scheduling/page')
  ),
  staticRoute('product-utm-links', () => import('./product/utm-links/page')),
  staticRoute('card', () => import('./card/page')),
  staticRoute('youtube-thumbnails', () => import('./youtube-thumbnails/page')),
  staticRoute('about', () => import('./about/page')),
  staticRoute('values', () => import('./values/page')),
  staticRoute(
    'artist-notifications',
    () => import('./artist-notifications/page')
  ),
  staticRoute('artist-profile', () => import('./artist-profile/page')),
  staticRoute('alternatives', () => import('./alternatives/page')),
  staticRoute('developers', () => import('./developers/page')),
  staticRoute('api-versioning', () => import('./api-versioning/page')),
];

function marketingMetadataRoutes(): MarketingMetadataRoute[] {
  return [
    ...MARKETING_METADATA_STATIC_ROUTES,
    ...getAlternativeSlugs().map(slug => ({
      id: `alternatives/${slug}`,
      load: () => import('./alternatives/[slug]/page'),
      params: { slug },
    })),
    ...getComparisonSlugs().map(slug => ({
      id: `compare/${slug}`,
      load: () => import('./compare/[slug]/page'),
      params: { slug },
    })),
    {
      id: 'home',
      load: () => import('../(home)/page'),
    },
    {
      id: 'launch',
      load: () => import('./launch/page'),
    },
  ];
}

export async function resolveRouteMetadata(
  route: MarketingMetadataRoute
): Promise<Metadata> {
  const routeModule = await route.load();
  if (typeof routeModule.generateMetadata === 'function') {
    return (routeModule.generateMetadata as GenerateMetadata)({
      params: Promise.resolve(route.params ?? {}),
    });
  }
  if (!routeModule.metadata) throw new Error(`${route.id} exports no metadata`);
  return routeModule.metadata;
}

/** Search-console tokens the home routes read from env at request time. */
const SITE_VERIFICATION_TEST_ENV = {
  NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION: 'google-verification-token',
  NEXT_PUBLIC_BING_SITE_VERIFICATION: 'bing-verification-token',
  NEXT_PUBLIC_YANDEX_SITE_VERIFICATION: 'yandex-verification-token',
  NEXT_PUBLIC_PINTEREST_VERIFICATION: 'pinterest-verification-token',
} as const;

/**
 * JSON form of a metadata object that keeps every distinction Next sees:
 * URL instances and explicit undefined values survive the round trip.
 */
function serializeMetadata(metadata: Metadata): unknown {
  return JSON.parse(
    JSON.stringify(metadata, function replacer(key, value) {
      const raw = key === '' ? value : (this as Record<string, unknown>)[key];
      if (raw instanceof URL) return { $url: raw.href };
      if (raw === undefined) return '$undefined';
      return value;
    })
  );
}

/**
 * JOV-17663: route metadata moved from hand-copied objects onto one builder.
 * The fixture holds what every route rendered before the move; each route has
 * to keep rendering exactly that, and each record has to go through the
 * builder rather than a page-local copy.
 */
const LEGACY_METADATA = JSON.parse(
  readFileSync(
    join(
      process.cwd(),
      'tests/fixtures/marketing/marketing-route-metadata.json'
    ),
    'utf8'
  )
) as Record<string, unknown>;

const ROUTES = marketingMetadataRoutes();

function requireRecord<T>(value: T | null | undefined, id: string): T {
  if (!value) throw new Error(`Missing content for ${id}`);
  return value;
}

const SEO_RECORD_BY_ROUTE: Readonly<Record<string, () => MarketingSeoRecord>> =
  {
    product: () => PRODUCT_SEO,
    'product-command-palette': () => COMMAND_PALETTE_SEO,
    'product-dsp-links': () => DSP_LINKS_SEO,
    'product-isrc': () => ISRC_SEO,
    'product-link-analytics': () => LINK_ANALYTICS_SEO,
    'product-pre-save': () => PRE_SAVE_SEO,
    'product-release-scheduling': () => RELEASE_SCHEDULING_SEO,
    'product-utm-links': () => UTM_LINKS_SEO,
    card: () => CARD_SEO,
    'youtube-thumbnails': () => YOUTUBE_THUMBNAILS_SEO,
    values: () => VALUES_SEO,
    developers: () => DEVELOPERS_SEO,
  };

function seoRecordFor(id: string, params?: Record<string, string>) {
  const slug = params?.slug ?? '';
  if (id.startsWith('alternatives/'))
    return alternativeSeo(requireRecord(getAlternative(slug), id));
  if (id.startsWith('compare/'))
    return comparisonSeo(requireRecord(getComparison(slug), id));
  return SEO_RECORD_BY_ROUTE[id]?.();
}

describe('marketing route metadata parity (JOV-17663)', () => {
  beforeEach(() => {
    for (const [name, value] of Object.entries(SITE_VERIFICATION_TEST_ENV))
      vi.stubEnv(name, value);
  });

  it('checks every route the legacy fixture recorded', () => {
    expect(ROUTES.map(route => route.id).sort()).toEqual(
      Object.keys(LEGACY_METADATA).sort()
    );
  });

  it.each(ROUTES.map(route => [route.id, route] as const))(
    '%s renders exactly the metadata it shipped with',
    async (id, route) => {
      const metadata = await resolveRouteMetadata(route);
      expect(serializeMetadata(metadata)).toStrictEqual(LEGACY_METADATA[id]);
    }
  );

  it.each(
    ROUTES.filter(route => seoRecordFor(route.id, route.params)).map(
      route => [route.id, route] as const
    )
  )('%s builds its metadata from its SEO record', async (id, route) => {
    const record = seoRecordFor(id, route.params);
    if (!record) throw new Error(`No SEO record for ${id}`);
    expect(await resolveRouteMetadata(route)).toStrictEqual(
      buildMarketingMetadata(record)
    );
  });
});
