import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Braces,
  Calendar,
  Check,
  ChevronRight,
  FileCode2,
  LifeBuoy,
  ListChecks,
  Rss,
  Terminal,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MarketingContainer, MarketingHero } from '@/components/marketing';
import {
  ChangelogDailyPost,
  type ChangelogNeighbor,
} from '@/components/marketing/changelog/ChangelogDailyPost';
import { ChangelogTimeline } from '@/components/marketing/changelog/ChangelogTimeline';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { CHANGELOG_COPY } from '@/data/marketing/changelogCopy';
import { PRODUCT_UPDATES_STATUS_COPY } from '@/data/marketing/productUpdatesCopy';
import {
  changelogInlineText,
  changelogVersionLabel,
} from '@/lib/changelog-parser';
import { getChangelogReleases } from '@/lib/changelog-source';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
} from '@/lib/constants/schemas';
import {
  applyCustomerChangelogEditorialToRelease,
  projectCustomerChangelog,
} from '@/lib/customer-changelog';
import { documentTitle } from '@/lib/seo/document-title';
import '../changelog-day-row.css';
import '../changelog-editorial.css';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';

export const revalidate = false;

const CHANGELOG_OG_IMAGE = `${BASE_URL}/og/default.png`;

function releaseDescription(
  label: string,
  summary: string | null | undefined
): string {
  return summary
    ? changelogInlineText(summary)
    : `Features, improvements, and fixes in ${APP_NAME} ${label}.`;
}

type ChangelogReleasePageProps = {
  readonly params: Promise<{ readonly version: string }>;
};

export async function generateStaticParams() {
  const releases = await getChangelogReleases();
  return releases.map(release => ({ version: release.version }));
}

export async function generateMetadata({
  params,
}: ChangelogReleasePageProps): Promise<Metadata> {
  const { version } = await params;
  const releases = await getChangelogReleases();
  const source = releases.find(candidate => candidate.version === version);
  if (!source) return NOT_FOUND_METADATA;
  const release = applyCustomerChangelogEditorialToRelease(source);

  const canonical = `${BASE_URL}/changelog/${encodeURIComponent(version)}`;
  const label = changelogVersionLabel(version);
  const description = releaseDescription(label, release.summary);
  return {
    title: documentTitle(`${APP_NAME} ${label}`),
    description,
    alternates: { canonical },
    openGraph: {
      title: `${APP_NAME} ${label}`,
      description,
      type: 'article',
      url: canonical,
      publishedTime: release.date ? `${release.date}T00:00:00Z` : undefined,
      images: [
        { url: CHANGELOG_OG_IMAGE, width: 1200, height: 630, alt: APP_NAME },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${APP_NAME} ${label}`,
      description,
      images: [CHANGELOG_OG_IMAGE],
    },
  };
}

/** "28 Aug 2026" — the pen meta-row date format (day-first, UTC-stable). */
function formatShipDate(iso: string): string {
  try {
    return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  } catch {
    return iso;
  }
}

type ResourceLink = {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly href: string;
  readonly sub: string;
};

const TECHNICAL_RESOURCE_LINKS: readonly ResourceLink[] = [
  {
    icon: Rss,
    label: 'RSS Feed',
    href: `${APP_ROUTES.CHANGELOG}/feed.xml`,
    sub: '/changelog/feed.xml',
  },
  {
    icon: Braces,
    label: 'JSON Feed',
    href: `${APP_ROUTES.CHANGELOG}/feed.json`,
    sub: '/changelog/feed.json',
  },
  {
    icon: Terminal,
    label: 'Developers',
    href: APP_ROUTES.DEVELOPERS,
    sub: 'Public artist API',
  },
  {
    icon: FileCode2,
    // ui-casing-allow: OpenAPI is the canonical API name
    label: 'OpenAPI Contract',
    href: '/openapi.json',
    sub: '/openapi.json',
  },
];

const DAILY_RESOURCE_LINKS: readonly ResourceLink[] = [
  {
    icon: ListChecks,
    // ui-casing-allow: sentence-case navigation link
    label: 'All updates',
    href: APP_ROUTES.CHANGELOG,
    sub: '/changelog',
  },
  {
    icon: Rss,
    label: 'RSS Feed',
    href: `${APP_ROUTES.CHANGELOG}/feed.xml`,
    sub: '/changelog/feed.xml',
  },
  {
    icon: LifeBuoy,
    label: 'Support',
    href: APP_ROUTES.SUPPORT,
    sub: 'Help Center and contact',
  },
  {
    icon: Terminal,
    // ui-casing-allow: sentence-case link to developer changelog
    label: 'Developer updates',
    href: `${APP_ROUTES.DEVELOPERS}#developer-changelog`,
    sub: 'API and tool changes',
  },
];

function sortReleasesNewestFirst<T extends { readonly date: string }>(
  items: readonly T[]
): T[] {
  return [...items].sort((left, right) => {
    if (left.date && right.date && left.date !== right.date) {
      return right.date.localeCompare(left.date);
    }
    if (left.date && !right.date) return -1;
    if (!left.date && right.date) return 1;
    return 0;
  });
}

/** The nearest day with something published, named by its headline. */
function dailyNeighbor(
  releases: Awaited<ReturnType<typeof getChangelogReleases>>
): ChangelogNeighbor | undefined {
  for (const release of releases) {
    if (release.kind !== 'daily') continue;
    const title = projectCustomerChangelog([release])[0]?.title;
    if (title) return { version: release.version, title };
  }
  return undefined;
}

export default async function ChangelogReleasePage({
  params,
}: ChangelogReleasePageProps) {
  const { version } = await params;
  const releases = sortReleasesNewestFirst(await getChangelogReleases());
  const releaseIndex = releases.findIndex(
    candidate => candidate.version === version
  );
  const source = releaseIndex === -1 ? undefined : releases[releaseIndex];
  if (!source) notFound();
  const isDailyPost = source.kind === 'daily';
  // Same headlines, withdrawals, and audience boundary as /changelog.
  const release = applyCustomerChangelogEditorialToRelease(source);

  const isLatest = releaseIndex === 0;
  const olderRelease = releases[releaseIndex + 1];
  const newerRelease =
    releaseIndex > 0 ? releases[releaseIndex - 1] : undefined;
  const hasRemovals = release.sections.removed.length > 0;
  const resourceLinks = isDailyPost
    ? DAILY_RESOURCE_LINKS
    : TECHNICAL_RESOURCE_LINKS;
  const updateCount = Object.values(release.sections).reduce(
    (total, entries) => total + entries.length,
    0
  );

  const canonical = `${BASE_URL}/changelog/${encodeURIComponent(version)}`;
  // Undated releases get breadcrumbs only: Article requires datePublished.
  const label = changelogVersionLabel(version);
  const title = projectCustomerChangelog([source])[0]?.title ?? label;
  const articleSchema = release.date
    ? buildArticleSchema({
        headline: `${APP_NAME} ${label}`,
        description: releaseDescription(label, release.summary),
        datePublished: release.date,
        authorName: APP_NAME,
        url: canonical,
      })
    : null;
  const breadcrumbSchema = buildBreadcrumbSchema([
    { name: APP_NAME, url: BASE_URL },
    { name: 'Changelog', url: `${BASE_URL}${APP_ROUTES.CHANGELOG}` },
    { name: label, url: canonical },
  ]);

  if (isDailyPost && updateCount > 0) {
    const [lead, ...rest] = projectCustomerChangelog([source]);
    if (lead) {
      return (
        <div className='min-h-screen bg-page text-primary-token'>
          {articleSchema ? (
            <script type='application/ld+json'>{articleSchema}</script>
          ) : null}
          <script type='application/ld+json'>{breadcrumbSchema}</script>
          <MarketingContainer width='page'>
            <ChangelogDailyPost
              entries={[lead, ...rest]}
              older={dailyNeighbor(releases.slice(releaseIndex + 1))}
              newer={dailyNeighbor(releases.slice(0, releaseIndex).reverse())}
            />
          </MarketingContainer>
        </div>
      );
    }
  }

  return (
    <section className='min-h-screen bg-base text-primary-token'>
      {articleSchema ? (
        <script type='application/ld+json'>{articleSchema}</script>
      ) : null}
      <script type='application/ld+json'>{breadcrumbSchema}</script>
      <div className='marketing-hero-dock relative overflow-hidden'>
        <div
          aria-hidden='true'
          className='hero-glow pointer-events-none absolute inset-0'
        />
        <MarketingHero variant='left' className='relative z-10'>
          <nav aria-label={CHANGELOG_COPY.release.breadcrumbLabel}>
            <ol className='flex flex-wrap items-center gap-2 font-mono text-app'>
              <li>
                <Link
                  href={APP_ROUTES.CHANGELOG}
                  className='text-quaternary-token transition-colors duration-subtle hover:text-secondary-token'
                >
                  /changelog
                </Link>
              </li>
              <li aria-hidden='true'>
                <ChevronRight className='size-3 text-quaternary-token' />
              </li>
              <li aria-current='page' className='text-accent'>
                {/* ui-casing-allow: version or date path segment */}/
                {changelogVersionLabel(release.version)}
              </li>
            </ol>
          </nav>

          <div className='mt-8 flex flex-wrap items-center gap-5'>
            <h1 className='changelog-version-identity line-clamp-2 font-mono text-primary-token'>
              {title}
            </h1>
            <div className='flex flex-col items-start gap-2'>
              {isLatest && (
                <span className='rounded-full bg-success-subtle px-3 py-1 font-mono text-app font-semibold tracking-wide text-success'>
                  {CHANGELOG_COPY.release.currentBadge}
                </span>
              )}
              {!isDailyPost && !hasRemovals && (
                <span className='rounded-full border border-strong px-3 py-1 font-mono text-app font-medium tracking-wide text-secondary-token'>
                  {CHANGELOG_COPY.release.noBreakingChangesBadge}
                </span>
              )}
            </div>
          </div>

          {release.summary && (
            <p className='changelog-release-title mt-6 max-w-3xl text-balance text-primary-token'>
              {changelogInlineText(release.summary)}
            </p>
          )}

          <div className='mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-xs text-quaternary-token'>
            {release.date && (
              <span className='flex items-center gap-2'>
                <Calendar aria-hidden='true' className='size-3.5' />
                Shipped {formatShipDate(release.date)}
              </span>
            )}
            <span className='flex items-center gap-2'>
              <ListChecks aria-hidden='true' className='size-3.5' />
              {updateCount} update{updateCount === 1 ? '' : 's'}
            </span>
          </div>
        </MarketingHero>
      </div>

      <MarketingContainer width='page' className='pb-20 sm:pb-28'>
        <div className='border-t border-subtle pt-14'>
          {updateCount === 0 && release !== source ? (
            <p role='status' className='text-secondary-token'>
              {PRODUCT_UPDATES_STATUS_COPY.updateUnpublished}
            </p>
          ) : (
            <ChangelogTimeline releases={[release]} showEntryHeader={false} />
          )}
        </div>

        <section aria-labelledby='release-resources' className='mt-6'>
          <h2
            id='release-resources'
            className='changelog-resources-heading line-clamp-2 tracking-tight text-primary-token'
          >
            {/* ui-casing-allow: founder-locked pen copy (iekBP) */}
            Resources for this release
          </h2>
          <ul className='mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4'>
            {resourceLinks.map(resource => (
              <li key={resource.href}>
                <Link
                  href={resource.href}
                  className='group flex h-full flex-col gap-3 rounded-xl border border-subtle bg-surface-0 p-6 transition-colors duration-subtle hover:border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
                >
                  <span className='flex items-center justify-between'>
                    <resource.icon
                      aria-hidden='true'
                      className='size-4.5 text-accent'
                    />
                    <ArrowUpRight
                      aria-hidden='true'
                      className='size-3.5 text-quaternary-token transition-colors duration-subtle group-hover:text-secondary-token'
                    />
                  </span>
                  <span className='text-base font-semibold text-primary-token'>
                    {resource.label}
                  </span>
                  <span className='font-mono text-2xs leading-normal text-quaternary-token'>
                    {resource.sub}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <nav
          aria-label={CHANGELOG_COPY.release.navigationLabel}
          className='mt-18 grid gap-5 sm:grid-cols-2'
        >
          <div className='border-t border-subtle pt-6'>
            <p className='flex items-center gap-2 font-mono text-2xs font-medium tracking-widest text-quaternary-token'>
              <ArrowLeft aria-hidden='true' className='size-3.5' />
              {/* ui-casing-allow: founder-locked pen copy (iekBP) */}Previous
              release
            </p>
            {olderRelease ? (
              <>
                <Link
                  href={`/changelog/${encodeURIComponent(olderRelease.version)}`}
                  className='mt-2 inline-block font-mono text-sm font-medium text-accent underline-offset-4 transition-colors duration-subtle hover:underline'
                >
                  {/* ui-casing-allow: semantic version or date-key string */}
                  {changelogVersionLabel(olderRelease.version)}
                </Link>
                {olderRelease.date && (
                  <p className='mt-2 text-xs text-quaternary-token'>
                    {formatShipDate(olderRelease.date)}
                  </p>
                )}
              </>
            ) : (
              <p className='mt-2 text-xs text-quaternary-token'>
                {CHANGELOG_COPY.release.earliestRelease}
              </p>
            )}
          </div>

          <div className='border-t border-subtle pt-6'>
            {newerRelease ? (
              <>
                <p className='flex items-center gap-2 font-mono text-2xs font-medium tracking-widest text-quaternary-token'>
                  {/* ui-casing-allow: founder-locked pen copy (iekBP) */}Next
                  release
                </p>
                <Link
                  href={`/changelog/${encodeURIComponent(newerRelease.version)}`}
                  className='mt-2 inline-block font-mono text-sm font-medium text-accent underline-offset-4 transition-colors duration-subtle hover:underline'
                >
                  {/* ui-casing-allow: semantic version or date-key string */}
                  {changelogVersionLabel(newerRelease.version)}
                </Link>
                {newerRelease.date && (
                  <p className='mt-2 text-xs text-quaternary-token'>
                    {formatShipDate(newerRelease.date)}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className='flex items-center gap-2 font-mono text-2xs font-medium tracking-widest text-quaternary-token'>
                  {/* ui-casing-allow: founder-locked pen copy (iekBP) */}You
                  are on the latest
                  <Check aria-hidden='true' className='size-3.5 text-success' />
                </p>
                <Link
                  href={APP_ROUTES.CHANGELOG}
                  className='mt-2 inline-flex items-center gap-2 font-mono text-sm font-medium text-accent underline-offset-4 transition-colors duration-subtle hover:underline'
                >
                  {/* ui-casing-allow: founder-locked pen copy (iekBP) */}All
                  releases
                  <ArrowRight aria-hidden='true' className='size-3.5' />
                </Link>
              </>
            )}
          </div>
        </nav>
      </MarketingContainer>
    </section>
  );
}
