import type { Metadata } from 'next';
import { AgentConnectorDocs } from '@/components/features/developers/AgentConnectorDocs';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { marketingOgImage } from '@/data/marketingOgCards';
import snapshot from '@/lib/agent-distribution/generated/tools-list.snapshot.json';
import { LISTING } from '@/lib/agent-distribution/listing';
import { MARKETPLACE_OFFERS_PATH } from '@/lib/agent-distribution/offers';
import { buildBreadcrumbSchema } from '@/lib/constants/schemas';
import { documentTitle } from '@/lib/seo/document-title';

const PAGE_TITLE = 'Jovie MCP connector for agents';
const PAGE_URL = `${BASE_URL}${APP_ROUTES.DEVELOPERS_AGENTS}`;

export const metadata: Metadata = {
  title: documentTitle(PAGE_TITLE),
  description: LISTING.oneLiner,
  alternates: {
    canonical: PAGE_URL,
    types: {
      'application/json': [
        {
          url: `${BASE_URL}${MARKETPLACE_OFFERS_PATH}`,
          title: 'Marketplace offer metadata',
        },
      ],
    },
  },
  openGraph: {
    title: PAGE_TITLE,
    description: LISTING.oneLiner,
    url: PAGE_URL,
    type: 'article',
    images: [marketingOgImage('developers')],
  },
  twitter: {
    card: 'summary_large_image',
    images: [marketingOgImage('developers').url],
  },
};

const BREADCRUMB_SCHEMA = buildBreadcrumbSchema([
  { name: APP_NAME, url: BASE_URL },
  { name: 'Developers', url: `${BASE_URL}${APP_ROUTES.DEVELOPERS}` },
  { name: LISTING.docsPage.title, url: PAGE_URL },
]);

export default function AgentConnectorDocsPage() {
  return (
    <>
      <script type='application/ld+json'>{BREADCRUMB_SCHEMA}</script>
      <AgentConnectorDocs
        listing={LISTING}
        toolsListHash={snapshot.toolsListHash}
        tools={snapshot.tools}
      />
    </>
  );
}
