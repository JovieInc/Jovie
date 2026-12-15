import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import '@/components/marketing/MarketingRouteHero.css';
import { MarketingContainer, MarketingHero } from '@/components/marketing';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { marketingOgImage } from '@/data/marketingOgCards';
import { MARKETPLACE_LISTINGS_PATH } from '@/lib/agent-distribution/offers';
import {
  PUBLIC_ARTIST_API_EXAMPLE_PROFILE_URL,
  PUBLIC_ARTIST_API_RATE_LIMIT,
  PUBLIC_ARTIST_API_RATE_LIMIT_POLICY,
  PUBLIC_ARTIST_API_RATE_LIMIT_POLICY_VALUE,
  PUBLIC_ARTIST_API_RATE_LIMIT_WINDOW_SECONDS,
} from '@/lib/api/v1/contract';
import { getDeveloperChangelogEntries } from '@/lib/changelog-source';
import { buildBreadcrumbSchema } from '@/lib/constants/schemas';
import { formatCustomerChangelogDate } from '@/lib/customer-changelog';
import { documentTitle } from '@/lib/seo/document-title';

export const revalidate = false;

const PAGE_TITLE = 'Jovie API for public profiles';
const DESCRIPTION =
  'Build with the Jovie public profile API. Find the OpenAPI spec, authentication and rate limit guidance, MCP connectors, CLI, and JavaScript SDK.';

export const metadata: Metadata = {
  title: documentTitle(PAGE_TITLE),
  description: DESCRIPTION,
  alternates: {
    canonical: `${BASE_URL}${APP_ROUTES.DEVELOPERS}`,
  },
  openGraph: {
    title: PAGE_TITLE,
    description: DESCRIPTION,
    url: `${BASE_URL}${APP_ROUTES.DEVELOPERS}`,
    type: 'website',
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
]);

const RESOURCE_LINKS = [
  {
    href: '/api/v1',
    label: 'Public API Capability Index',
    description:
      'A stable, non-enumerating 200 response describing the anonymous read-only API.',
  },
  {
    href: '/openapi.json',
    // "OpenAPI" is a fixed technical spec name the casing linter can't
    // validate; kept identical to the matching, test-pinned link text on
    // /api-versioning (ui-casing-allow: fixed technical spec name)
    label: 'OpenAPI 3.1 contract',
    description: 'The machine-readable contract for the public profile API.',
  },
  {
    href: '/cli',
    // ui-casing-allow: existing link label; MCP is the product acronym
    label: 'Jovie CLI and MCP server',
    description:
      'Anonymous `jovie` commands for agents: read public profile data and create claimable profiles.',
  },
  {
    href: MARKETPLACE_LISTINGS_PATH,
    label: 'Marketplace Listings',
    description: 'See the prepared listings for the Jovie agent connector.',
  },
  {
    href: APP_ROUTES.DEVELOPERS_AGENTS,
    label: 'Jovie Agent Connector',
    description:
      'The connector for assistants: tools, authentication, limits and draft expiry.',
  },
  {
    href: '/api-versioning',
    // ui-casing-allow: sentence-case labels per marketing plan phase 1
    label: 'API versioning and deprecation policy',
    description:
      // "Deprecation" and "Sunset" are the literal RFC 9745/8594 HTTP header
      // names (ui-casing-allow: literal HTTP header names)
      'Active v1 lifecycle boundary, additive versus breaking changes, and future Deprecation and Sunset signals.',
  },
  {
    href: '/llms.txt',
    label: 'llms.txt', // ui-casing-allow: literal, case-sensitive filename; also asserted verbatim by page.test.tsx
    description: 'A concise guide to Jovie’s public site and agent surfaces.',
  },
  {
    href: '/llms-full.txt',
    label: 'llms-full.txt', // ui-casing-allow: literal, case-sensitive filename; also asserted verbatim by page.test.tsx
    description: 'The expanded version of the site guide.',
  },
  {
    href: `${APP_ROUTES.CLI}#javascript-client`,
    // ui-casing-allow: JavaScript and SDK retain their conventional spelling
    label: 'Jovie JavaScript SDK',
    description: 'Call the public profile API from your application.',
  },
] as const;

const MAX_DEVELOPER_CHANGELOG_ENTRIES = 6;

export default async function DevelopersPage() {
  const developerUpdates = (await getDeveloperChangelogEntries()).slice(
    0,
    MAX_DEVELOPER_CHANGELOG_ENTRIES
  );

  return (
    <>
      <script type='application/ld+json'>{BREADCRUMB_SCHEMA}</script>

      <MarketingHero
        variant='unstyled'
        headingId='developers-hero-heading'
        testId='developers-hero'
        className='marketing-hero-dock marketing-hero-dock--inset relative w-full overflow-hidden pt-20 pb-16 sm:pt-24 sm:pb-24 lg:pt-28 lg:pb-32'
      >
        <div className='marketing-route-hero__media' aria-hidden='true'>
          <Image
            src='/images/hero/developers-hero.webp'
            alt=''
            fill
            sizes='100vw'
            priority
          />
        </div>
        <div className='marketing-route-hero__scrim' aria-hidden='true' />
        <div
          className='marketing-route-hero__accent marketing-route-hero__accent--purple'
          aria-hidden='true'
        />
        <MarketingContainer
          width='page'
          className='marketing-route-hero__content'
        >
          <p className='text-sm font-medium text-tertiary-token'>Developers</p>
          <h1
            id='developers-hero-heading'
            className='system-b-marketing-route-title mt-6 max-w-3xl text-primary-token line-clamp-2'
          >
            {/* ui-casing-allow: marketing headline, sentence case per DESIGN.md */}
            {PAGE_TITLE}
          </h1>
          <p className='mt-6 max-w-2xl text-lg leading-relaxed text-secondary-token'>
            Read public profiles, releases, events, and merch with Jovie&apos;s
            anonymous, read-only API. Start with the contract, then follow the
            links returned for each profile.
          </p>
          <div className='mt-8 flex flex-wrap gap-3'>
            <Link
              href='/openapi.json'
              className='rounded-full bg-btn-primary px-5 py-3 text-sm font-medium text-btn-primary-foreground transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
            >
              Read the OpenAPI contract
            </Link>
            <Link
              href='/llms.txt'
              className='rounded-full border border-subtle px-5 py-3 text-sm font-medium text-primary-token transition-colors hover:border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
            >
              Read llms.txt
            </Link>
          </div>
        </MarketingContainer>
      </MarketingHero>

      <MarketingContainer width='prose' className='pb-20 sm:pb-28'>
        <div className='space-y-16'>
          <section aria-labelledby='quickstart-heading'>
            <h2
              id='quickstart-heading'
              className='text-2xl font-semibold tracking-tight text-primary-token line-clamp-2'
            >
              Quickstart
            </h2>
            <p className='mt-4 text-base leading-relaxed text-secondary-token'>
              Fetch one public creator&apos;s structured profile with a normal
              HTTP GET request.{' '}
              <Link
                href={PUBLIC_ARTIST_API_EXAMPLE_PROFILE_URL}
                className='text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
              >
                Open the example profile JSON
              </Link>{' '}
              or substitute another public Jovie handle.
            </p>
            <pre className='mt-6 overflow-x-auto rounded-xl border border-subtle bg-surface-0 p-5 text-sm leading-relaxed text-secondary-token'>
              <code>{`curl -i ${PUBLIC_ARTIST_API_EXAMPLE_PROFILE_URL}`}</code>
            </pre>
            <p className='mt-4 text-base leading-relaxed text-secondary-token'>
              The response includes the profile identity plus public releases,
              upcoming events, merch, and related resource links. Unknown or
              non-public profiles return a JSON 404 response.
            </p>
          </section>

          <section aria-labelledby='agent-quickstart-heading'>
            <h2
              id='agent-quickstart-heading'
              className='text-2xl font-semibold tracking-tight text-primary-token line-clamp-2'
            >
              {/* ui-casing-allow: marketing headline, sentence case per DESIGN.md */}
              Agent quickstart
            </h2>
            <p className='mt-4 text-base leading-relaxed text-secondary-token'>
              Start from the same profile endpoint as the quickstart above, then
              follow the resource links in the response. This API is anonymous
              and read-only. Owner-only tools require authenticated profile
              ownership.
            </p>
            <p className='mt-4 text-base leading-relaxed text-secondary-token'>
              For agent context, read{' '}
              <Link
                href='/llms.txt'
                className='text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
              >
                /llms.txt
              </Link>{' '}
              or a specific profile&apos;s <code>{'{username}/llms.txt'}</code>,
              and run the same jobs from a terminal with the{' '}
              <Link
                href={APP_ROUTES.CLI}
                className='text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
              >
                /cli
              </Link>
              .
            </p>
          </section>

          <section aria-labelledby='resources-heading'>
            <h2
              id='resources-heading'
              className='text-2xl font-semibold tracking-tight text-primary-token line-clamp-2'
            >
              {/* ui-casing-allow: marketing headline, sentence case per DESIGN.md */}
              Machine-readable resources
            </h2>
            <ul className='mt-6 grid gap-6 sm:grid-cols-2'>
              {RESOURCE_LINKS.map(resource => (
                <li key={resource.href}>
                  <Link
                    href={resource.href}
                    className='text-base font-medium text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
                  >
                    {resource.label}
                  </Link>
                  <p className='mt-2 text-sm leading-relaxed text-secondary-token'>
                    {resource.description}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          {developerUpdates.length > 0 ? (
            <section
              id='developer-changelog'
              aria-labelledby='developer-changelog-heading'
            >
              <h2
                id='developer-changelog-heading'
                className='text-balance truncate text-2xl font-semibold tracking-tight text-primary-token'
              >
                {/* ui-casing-allow: marketing headline, sentence case per DESIGN.md */}
                API and tool updates
              </h2>
              <p className='mt-4 text-pretty text-base leading-relaxed text-secondary-token'>
                Recent changes to the public profile API, agent discovery tools,
                and machine-readable contracts. Product updates live on the{' '}
                <Link
                  href={APP_ROUTES.CHANGELOG}
                  className='text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
                >
                  product changelog
                </Link>
                .
              </p>
              <ul className='mt-6 divide-y divide-subtle border-t border-b border-subtle'>
                {developerUpdates.map(update => (
                  <li key={update.id} id={update.slug} className='py-5'>
                    <div className='flex flex-wrap items-baseline justify-between gap-2'>
                      <h3 className='text-balance text-base font-semibold text-primary-token'>
                        {update.title}
                      </h3>
                      {update.date ? (
                        <time
                          dateTime={update.date}
                          className='font-mono text-xs text-tertiary-token'
                        >
                          {formatCustomerChangelogDate(update.date)}
                        </time>
                      ) : null}
                    </div>
                    {update.explanation ? (
                      <p className='mt-2 text-pretty text-sm leading-relaxed text-secondary-token'>
                        {update.explanation}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby='scope-heading'>
            <h2
              id='scope-heading'
              className='text-2xl font-semibold tracking-tight text-primary-token line-clamp-2'
            >
              {/* ui-casing-allow: marketing headline, sentence case per DESIGN.md */}
              Public by design
            </h2>
            <h3
              id='api-authentication'
              className='text-balance mt-6 text-base font-semibold text-primary-token'
            >
              API Authentication
            </h3>
            <p className='mt-2 text-base leading-relaxed text-secondary-token'>
              The public profile API provides anonymous GET access to data a
              creator has made public. Send requests without an API key, OAuth
              token, or developer account, and keep sensitive data out of
              requests. Owner-only tools require authenticated profile
              ownership.
            </p>
            <h3
              id='rate-limits'
              className='text-balance mt-6 text-base font-semibold text-primary-token'
            >
              Rate Limits
            </h3>
            <p className='mt-2 text-base leading-relaxed text-secondary-token'>
              Profile requests share a limit of {PUBLIC_ARTIST_API_RATE_LIMIT}{' '}
              requests per client IP in a fixed{' '}
              {PUBLIC_ARTIST_API_RATE_LIMIT_WINDOW_SECONDS}-second window with
              public music resolution and per-profile MCP. The API capability
              index and OpenAPI contract are available without using this quota.
            </p>
            <pre className='mt-4 whitespace-pre-wrap wrap-anywhere rounded-xl border border-subtle bg-surface-0 p-5 text-sm leading-relaxed text-secondary-token'>
              <code>{`RateLimit-Policy: ${PUBLIC_ARTIST_API_RATE_LIMIT_POLICY_VALUE}\nRateLimit: "${PUBLIC_ARTIST_API_RATE_LIMIT_POLICY}";a=99;w=57`}</code>
            </pre>
            <p className='mt-4 text-base leading-relaxed text-secondary-token'>
              <code>RateLimit</code> reports available requests and effective
              window seconds. A <code>429</code> includes{' '}
              <code>Retry-After</code> in seconds. Use it for retry timing. A{' '}
              <code>503</code> from an unavailable limiter includes the policy
              and retry timing.
            </p>
            <p className='mt-4 text-base leading-relaxed text-secondary-token'>
              Version v1 is active. A policy Link relation points to lifecycle
              guidance; active v1 responses do not claim Deprecation or Sunset.
            </p>
            <p className='mt-4 text-base leading-relaxed text-secondary-token'>
              For a human-oriented overview, visit{' '}
              <Link
                href={APP_ROUTES.SUPPORT}
                className='text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
              >
                Support
              </Link>
              .
            </p>
          </section>
        </div>
      </MarketingContainer>
    </>
  );
}
