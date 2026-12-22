import type { Metadata } from 'next';
import { BASE_URL } from '@/constants/app';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import { buildMarketingMetadata, describedOgImage } from '../marketingMetadata';
import { type PageRecord, pageRecordPath } from './pageRecord';

/**
 * Next metadata for a page record, read only from `record.seo`. `noindex`
 * records keep follow so internal links still pass discovery.
 */
export function buildPageRecordMetadata(record: PageRecord): Metadata {
  const { seo } = record;
  return buildMarketingMetadata({
    title: seo.title,
    description: seo.description,
    keywords: seo.keywords,
    canonical: `${BASE_URL}${pageRecordPath(record)}`,
    ...(record.status === 'noindex'
      ? { robots: { index: false, follow: true } }
      : {}),
    socialTitle: seo.socialTitle ?? seo.title,
    siteName: true,
    image: describedOgImage(`${BASE_URL}${seo.ogImage}`, seo.title),
    twitterHandle: COMPANY_IDENTITY.xHandle,
  });
}
