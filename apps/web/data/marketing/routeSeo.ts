import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { COMMAND_PALETTE_COPY } from '@/data/commandPaletteCopy';
import { DSP_LINKS_COPY } from '@/data/dspLinksCopy';
import { ISRC_COPY } from '@/data/isrcCopy';
import { JOVIE_CARD_COPY } from '@/data/jovieCardCopy';
import { LINK_ANALYTICS_COPY } from '@/data/linkAnalyticsCopy';
import {
  alternativeOgImage,
  comparisonOgImage,
  marketingOgImage,
} from '@/data/marketingOgCards';
import { PRE_SAVE_COPY } from '@/data/preSaveCopy';
import { PRODUCT_COPY } from '@/data/productCopy';
import { RELEASE_SCHEDULING_COPY } from '@/data/releaseSchedulingCopy';
import { UTM_LINKS_COPY } from '@/data/utmLinksCopy';
import { VALUES_COPY } from '@/data/valuesCopy';
import { YOUTUBE_THUMBNAILS_COPY } from '@/data/youtubeThumbnailsCopy';
import { PUBLIC_ARTIST_API_POLICY_URL } from '@/lib/api/v1/contract';
import { buildBreadcrumbSchema, buildFaqSchema } from '@/lib/constants/schemas';
import {
  NOINDEX_FOLLOW_ROBOTS,
  NOINDEX_ROBOTS,
} from '@/lib/seo/noindex-metadata';
import { API_VERSIONING_POLICY_TITLE } from './developerDocsCopy';
import {
  brandedSocialTitle,
  describedOgImage,
  MARKETING_DEFAULT_OG_IMAGE,
  type MarketingSeoRecord,
} from './marketingMetadata';

/**
 * SEO records for marketing routes (JOV-17663). Each route passes its record
 * to `buildMarketingMetadata`; copy stays in the route's copy module.
 */

interface SeoCopy {
  readonly title: string;
  readonly description: string;
}

/** Product feature landings: default share card, `Page | Jovie` social title. */
function featureLandingSeo(
  seo: SeoCopy,
  path: string,
  options: Pick<MarketingSeoRecord, 'documentTitle' | 'robots'> = {}
): MarketingSeoRecord {
  return {
    ...options,
    title: seo.title,
    description: seo.description,
    metadataBase: true,
    canonical: `${BASE_URL}${path}`,
    socialTitle: brandedSocialTitle(seo.title),
    siteName: true,
    image: MARKETING_DEFAULT_OG_IMAGE,
  };
}

export const PRODUCT_SEO = featureLandingSeo(
  PRODUCT_COPY.seo,
  APP_ROUTES.PRODUCT
);
export const COMMAND_PALETTE_SEO = featureLandingSeo(
  COMMAND_PALETTE_COPY.seo,
  APP_ROUTES.PRODUCT_COMMAND_PALETTE
);
export const DSP_LINKS_SEO = featureLandingSeo(
  DSP_LINKS_COPY.seo,
  APP_ROUTES.PRODUCT_DSP_LINKS
);
export const ISRC_SEO = featureLandingSeo(
  ISRC_COPY.seo,
  APP_ROUTES.PRODUCT_ISRC
);
export const LINK_ANALYTICS_SEO = featureLandingSeo(
  LINK_ANALYTICS_COPY.seo,
  APP_ROUTES.PRODUCT_LINK_ANALYTICS
);
export const PRE_SAVE_SEO = featureLandingSeo(
  PRE_SAVE_COPY.seo,
  APP_ROUTES.PRODUCT_PRE_SAVE
);
export const RELEASE_SCHEDULING_SEO = featureLandingSeo(
  RELEASE_SCHEDULING_COPY.seo,
  APP_ROUTES.PRODUCT_RELEASE_SCHEDULING
);
export const UTM_LINKS_SEO = featureLandingSeo(
  UTM_LINKS_COPY.seo,
  APP_ROUTES.PRODUCT_UTM_LINKS
);
export const CARD_SEO = featureLandingSeo(
  JOVIE_CARD_COPY.seo,
  APP_ROUTES.CARD,
  {
    documentTitle: true,
    robots: NOINDEX_ROBOTS,
  }
);
export const YOUTUBE_THUMBNAILS_SEO = featureLandingSeo(
  YOUTUBE_THUMBNAILS_COPY.seo,
  APP_ROUTES.YOUTUBE_THUMBNAILS,
  { robots: NOINDEX_ROBOTS }
);

/** The X handle is wired by the route itself. */
export const ARTIST_NOTIFICATIONS_SEO: MarketingSeoRecord = {
  title: ARTIST_NOTIFICATIONS_COPY.seo.title,
  description: ARTIST_NOTIFICATIONS_COPY.seo.description,
  metadataBase: true,
  canonical: `${BASE_URL}${APP_ROUTES.ARTIST_NOTIFICATIONS}`,
  socialTitle: brandedSocialTitle(ARTIST_NOTIFICATIONS_COPY.seo.title),
  siteName: true,
  image: describedOgImage(
    MARKETING_DEFAULT_OG_IMAGE.url,
    ARTIST_NOTIFICATIONS_COPY.seo.title
  ),
};

/** Social title and X handle are wired by the route itself. */
export const ARTIST_PROFILE_SEO: MarketingSeoRecord = {
  title: ARTIST_PROFILE_COPY.seo.title,
  description: ARTIST_PROFILE_COPY.seo.description,
  keywords: ARTIST_PROFILE_COPY.seo.keywords,
  canonical: `${BASE_URL}${APP_ROUTES.ARTIST_PROFILES}`,
  url: `${BASE_URL}/artist-profile`,
  robots: { index: false, follow: false },
  siteName: true,
  image: describedOgImage(
    MARKETING_DEFAULT_OG_IMAGE.url,
    ARTIST_PROFILE_COPY.seo.title
  ),
};

export const VALUES_SEO: MarketingSeoRecord = {
  title: VALUES_COPY.metadataTitle,
  documentTitle: true,
  description: VALUES_COPY.metadataDescription,
  keywords: VALUES_COPY.keywords,
  canonical: `${BASE_URL}/values`,
  socialDescription: VALUES_COPY.openGraphDescription,
  image: marketingOgImage('about'),
  twitterCopy: false,
};

/** The alternatives index; its description stays with the route's copy. */
export function alternativesIndexSeo(description: string): MarketingSeoRecord {
  return {
    title: 'Alternatives',
    documentTitle: true,
    description,
    canonical: `${BASE_URL}${APP_ROUTES.ALTERNATIVES}`,
    robots: NOINDEX_FOLLOW_ROBOTS,
    socialTitle: brandedSocialTitle('Alternatives'),
    image: marketingOgImage('alternatives'),
    twitterCopy: false,
  };
}

export const DEVELOPERS_SEO: MarketingSeoRecord = {
  title: 'Jovie API for public profiles',
  documentTitle: true,
  description:
    'Build with the Jovie public profile API. Find the OpenAPI spec, authentication and rate limit guidance, MCP connectors, CLI, and JavaScript SDK.',
  canonical: `${BASE_URL}${APP_ROUTES.DEVELOPERS}`,
  image: marketingOgImage('developers'),
  twitterCopy: false,
};

/** The API policy page; its description stays with the route's copy. */
export function apiVersioningSeo(description: string): MarketingSeoRecord {
  return {
    title: API_VERSIONING_POLICY_TITLE,
    documentTitle: true,
    description,
    canonical: PUBLIC_ARTIST_API_POLICY_URL,
    socialTitle: brandedSocialTitle(API_VERSIONING_POLICY_TITLE),
    ogType: 'article',
    image: marketingOgImage('api-versioning'),
    twitterCopy: false,
  };
}

interface EditorialEntry {
  readonly slug: string;
  readonly title: string;
  readonly metaDescription: string;
}

export function alternativeSeo(entry: EditorialEntry): MarketingSeoRecord {
  return {
    title: entry.title,
    description: entry.metaDescription,
    canonical: `${BASE_URL}/alternatives/${entry.slug}`,
    image: alternativeOgImage(entry.slug),
    twitterCopy: false,
  };
}

export function comparisonSeo(entry: EditorialEntry): MarketingSeoRecord {
  return {
    title: entry.title,
    documentTitle: true,
    description: entry.metaDescription,
    canonical: `${BASE_URL}/compare/${entry.slug}`,
    image: comparisonOgImage(entry.slug),
    twitterCopy: false,
  };
}

/** Breadcrumb trail for editorial entries filed under the blog. */
export function blogTrail(title: string, url: string) {
  return [
    { name: APP_NAME, url: BASE_URL },
    { name: 'Blog', url: `${BASE_URL}/blog` },
    { name: title, url },
  ];
}

/** FAQ and blog-trail breadcrumb JSON-LD for an editorial entry at `url`. */
export function editorialEntrySchemas(
  entry: Readonly<{
    title: string;
    faq: Array<{ question: string; answer: string }>;
  }>,
  url: string
): readonly string[] {
  return [
    buildFaqSchema(entry.faq),
    buildBreadcrumbSchema(blogTrail(entry.title, url)),
  ];
}
