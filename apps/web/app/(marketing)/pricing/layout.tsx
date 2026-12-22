import type { Metadata } from 'next';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { PRICING_PAGE_COPY } from '@/data/marketing/pricingPageCopy';
import { documentTitle } from '@/lib/seo/document-title';

export const revalidate = false;

const SOCIAL_TITLE = `${PRICING_PAGE_COPY.metadataTitle} | ${APP_NAME}`;

export const metadata: Metadata = {
  title: documentTitle(PRICING_PAGE_COPY.metadataTitle),
  description: PRICING_PAGE_COPY.metadataDescription,
  alternates: {
    canonical: `${BASE_URL}/pricing`,
  },
  openGraph: {
    title: SOCIAL_TITLE,
    description: PRICING_PAGE_COPY.metadataDescription,
    url: `${BASE_URL}/pricing`,
  },
  twitter: {
    card: 'summary',
    title: SOCIAL_TITLE,
    description: PRICING_PAGE_COPY.metadataDescription,
  },
};

export default function PricingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
