import type { Metadata } from 'next';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { documentTitle } from '@/lib/seo/document-title';

/**
 * One Next metadata builder for marketing routes (JOV-17663). A route's SEO
 * is a data record; this function is the only code that turns a record into
 * title, canonical, Open Graph and Twitter tags.
 */

export interface MarketingOgImage {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly alt?: string;
  readonly secureUrl?: string;
  readonly type?: string;
}

export interface MarketingSeoRecord {
  readonly title: string;
  /** Opt the document title out of the root template when it names the brand. */
  readonly documentTitle?: true;
  readonly description: string;
  /** Absolute canonical URL. */
  readonly canonical: string;
  /** Absolute Open Graph URL when it differs from the canonical. */
  readonly url?: string;
  readonly keywords?: readonly string[];
  readonly robots?: Metadata['robots'];
  readonly metadataBase?: true;
  readonly socialTitle?: string;
  readonly socialDescription?: string;
  readonly ogType?: 'website' | 'article';
  readonly siteName?: true;
  readonly image: MarketingOgImage;
  /** Twitter repeats the social title and description unless false. */
  readonly twitterCopy?: false;
  readonly twitterHandle?: string;
}

export const MARKETING_DEFAULT_OG_IMAGE: MarketingOgImage = {
  url: `${BASE_URL}/og/default.png`,
  width: 1200,
  height: 630,
};

/** The default share card with secure URL, alt text and MIME type. */
export function describedOgImage(url: string, alt: string): MarketingOgImage {
  return {
    url,
    secureUrl: url,
    width: 1200,
    height: 630,
    alt,
    type: 'image/png',
  };
}

/** Social title in the `Page | Jovie` form used by feature routes. */
export function brandedSocialTitle(title: string): string {
  return `${title} | ${APP_NAME}`;
}

export function buildMarketingMetadata(record: MarketingSeoRecord): Metadata {
  const socialTitle = record.socialTitle ?? record.title;
  const socialDescription = record.socialDescription ?? record.description;
  const { image, twitterHandle } = record;

  return {
    title: record.documentTitle ? documentTitle(record.title) : record.title,
    description: record.description,
    ...(record.keywords ? { keywords: [...record.keywords] } : {}),
    ...(record.metadataBase ? { metadataBase: new URL(BASE_URL) } : {}),
    alternates: { canonical: record.canonical },
    ...(record.robots ? { robots: record.robots } : {}),
    openGraph: {
      type: record.ogType ?? 'website',
      url: record.url ?? record.canonical,
      title: socialTitle,
      description: socialDescription,
      ...(record.siteName ? { siteName: APP_NAME } : {}),
      images: [{ ...image }],
    },
    twitter: {
      card: 'summary_large_image',
      ...(record.twitterCopy === false
        ? {}
        : { title: socialTitle, description: socialDescription }),
      images: [image.url],
      ...(twitterHandle ? { creator: twitterHandle, site: twitterHandle } : {}),
    },
  };
}

/**
 * Indexing tags shared by the homepage and the launch page: full index/follow
 * with large previews, plus search-console verification read at request time.
 */
export function buildSiteIndexingMetadata(
  env: Readonly<{
    NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?: string;
    NEXT_PUBLIC_BING_SITE_VERIFICATION?: string;
    NEXT_PUBLIC_YANDEX_SITE_VERIFICATION?: string;
    NEXT_PUBLIC_PINTEREST_VERIFICATION?: string;
  }>
): Pick<Metadata, 'robots' | 'verification' | 'other'> {
  return {
    robots: {
      index: true,
      follow: true,
      nocache: false,
      googleBot: {
        index: true,
        follow: true,
        noimageindex: false,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
    verification: {
      google: env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
    },
    other: {
      'msvalidate.01': env.NEXT_PUBLIC_BING_SITE_VERIFICATION ?? '',
      'yandex-verification': env.NEXT_PUBLIC_YANDEX_SITE_VERIFICATION ?? '',
      'p:domain_verify': env.NEXT_PUBLIC_PINTEREST_VERIFICATION ?? '',
    },
  };
}
