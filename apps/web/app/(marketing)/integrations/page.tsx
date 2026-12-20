import type { Metadata } from 'next';
import Link from 'next/link';
import { MarketingContainer } from '@/components/marketing';
import { BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { INTEGRATIONS_PAGE_COPY } from '@/data/marketing/integrationsPageCopy';
import { getConnectorAvailability } from '@/lib/connectors/availability.server';
import { getAdvertisedConnectorIntegrations } from '@/lib/connectors/capabilities';
import { buildBreadcrumbSchema } from '@/lib/constants/schemas';
import { documentTitle } from '@/lib/seo/document-title';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';

const PAGE_URL = `${BASE_URL}${APP_ROUTES.INTEGRATIONS}`;
export const metadata: Metadata = {
  robots: NOINDEX_ROBOTS,
  title: documentTitle('Integrations | Jovie'),
  description:
    'See the account integrations and specific capabilities available in Jovie.',
  alternates: { canonical: PAGE_URL },
};
const SCHEMA = buildBreadcrumbSchema([{ name: 'Integrations', url: PAGE_URL }]);
const RELATED = [
  { href: APP_ROUTES.DEVELOPERS, label: 'Developers' },
  { href: APP_ROUTES.CLI, label: 'Command Line' },
  { href: APP_ROUTES.PRICING, label: 'Pricing' },
];

// Public capabilities reflect deployment configuration. Rebuild this static
// reference when provider configuration changes; Settings checks live availability.
export const revalidate = false;

export default function IntegrationsDirectoryPage() {
  const integrations = getAdvertisedConnectorIntegrations(
    getConnectorAvailability()
  );
  return (
    <MarketingContainer width='page' className='py-12 sm:py-16'>
      <script type='application/ld+json'>{SCHEMA}</script>
      <div className='mb-8 max-w-prose-canonical space-y-3'>
        <h1 className='truncate text-3xl font-semibold tracking-tight text-primary'>
          {INTEGRATIONS_PAGE_COPY.title}
        </h1>
        <p className='text-secondary'>{INTEGRATIONS_PAGE_COPY.intro}</p>
        <Link
          href={APP_ROUTES.SETTINGS_CONNECTORS}
          className='text-sm text-primary underline underline-offset-4'
        >
          {INTEGRATIONS_PAGE_COPY.manageLink}
        </Link>
      </div>
      <div className='divide-y divide-subtle'>
        {integrations.map(integration => (
          <section
            key={integration.id}
            className='grid gap-3 py-6 sm:grid-cols-3'
            aria-labelledby={`integration-${integration.id}`}
          >
            <h2
              id={`integration-${integration.id}`}
              className='truncate text-lg font-medium text-primary'
            >
              {integration.label}
            </h2>
            <ul className='space-y-2 text-sm text-secondary sm:col-span-2'>
              {integration.capabilities.map(capability => (
                <li key={capability.id}>
                  {capability.label}
                  {capability.requiresApproval
                    ? INTEGRATIONS_PAGE_COPY.requiresApprovalSuffix
                    : ''}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {integrations.length === 0 && (
          <p className='py-6 text-secondary'>{INTEGRATIONS_PAGE_COPY.empty}</p>
        )}
      </div>
      <p className='pt-6 text-sm text-secondary'>
        {INTEGRATIONS_PAGE_COPY.relatedLabel}{' '}
        {RELATED.map(({ href, label }) => (
          <Link key={href} href={href} className='mr-3 underline'>
            {label}
          </Link>
        ))}
      </p>
    </MarketingContainer>
  );
}
