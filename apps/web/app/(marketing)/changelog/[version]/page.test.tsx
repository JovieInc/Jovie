import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CHANGELOG_COPY } from '@/data/marketing/changelogCopy';
import type { ChangelogRelease } from '@/lib/changelog-parser';
import { resolveCustomerChangelogHero } from '@/lib/customer-changelog';
import { applyRootTitleTemplate } from '@/lib/seo/document-title';
import { parseWhatsNewFeed, projectWhatsNew } from '@/lib/whats-new';

const mocks = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('next/navigation', () => ({
  notFound: mocks.notFound,
}));

const editorial = vi.hoisted(() => ({ withdrawn: new Set<string>() }));

vi.mock('@/lib/customer-changelog', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/customer-changelog')>();
  return {
    ...actual,
    applyCustomerChangelogEditorialToRelease: (release: ChangelogRelease) =>
      editorial.withdrawn.has(release.version)
        ? {
            ...release,
            sections: {
              featured: [],
              added: [],
              changed: [],
              fixed: [],
              removed: [],
            },
          }
        : actual.applyCustomerChangelogEditorialToRelease(release),
  };
});

const RELEASES: readonly ChangelogRelease[] = [
  {
    version: '26.9.0',
    kind: 'release',
    date: '2026-09-09',
    summary: 'Presence workspace ships **public visibility** reporting.',
    sections: {
      featured: [],
      added: ['**Visibility report:** weekly score with `source` citations.'],
      changed: ['Profile readiness checklist ordering.'],
      fixed: [],
      removed: [],
    },
  },
  {
    version: '26.8.0',
    kind: 'release',
    date: '2026-08-09',
    summary: 'Chat shell refinements.',
    sections: {
      featured: [],
      added: [],
      changed: ['Composer keeps drafts per thread.'],
      fixed: ['Streaming replies no longer jump the scroll position.'],
      removed: ['The legacy sidebar flyout.'],
    },
  },
  {
    version: '26.7.0',
    kind: 'release',
    date: '2026-07-21',
    summary: 'First public release in this set.',
    sections: {
      featured: [],
      added: ['**Release workspace:** keeps status and links together.'],
      changed: [],
      fixed: [],
      removed: [],
    },
  },
];

vi.mock('@/lib/changelog-source', () => ({
  getChangelogReleases: async () => RELEASES,
}));

import ChangelogReleasePage, {
  generateMetadata,
  generateStaticParams,
} from './page';

async function renderVersion(version: string) {
  const jsx = await ChangelogReleasePage({
    params: Promise.resolve({ version }),
  });
  return render(jsx);
}

describe('ChangelogReleasePage', () => {
  it('renders the release header, body sections, resources, and navigation', async () => {
    await renderVersion('26.9.0');

    expect(
      screen.queryByTestId('changelog-version-hero-photo')
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'v26.9.0' })
    ).toBeVisible();
    expect(screen.getByText('Current')).toBeVisible();
    expect(screen.getByText('No breaking changes')).toBeVisible();
    expect(screen.getByRole('link', { name: '/changelog' })).toHaveAttribute(
      'href',
      '/changelog'
    );
    expect(screen.getByText('/v26.9.0')).toBeVisible();
    expect(screen.getByText('Shipped 9 Sept 2026')).toBeVisible();
    expect(screen.getByText('2 updates')).toBeVisible();
    expect(
      screen.getByText('Presence workspace ships public visibility reporting.')
    ).toBeVisible();

    expect(screen.getByText("What's new")).toBeVisible();
    expect(screen.getByText('Visibility report')).toBeVisible();
    expect(screen.getByText('source', { selector: 'code' })).toBeVisible();
    expect(screen.getAllByText('Improved')).toHaveLength(2);

    expect(
      screen.getByRole('heading', { name: 'Resources for this release' })
    ).toBeVisible();
    expect(screen.getByRole('link', { name: /RSS Feed/ })).toHaveAttribute(
      'href',
      '/changelog/feed.xml'
    );
    expect(screen.getByRole('link', { name: /JSON Feed/ })).toHaveAttribute(
      'href',
      '/changelog/feed.json'
    );
    expect(screen.getByRole('link', { name: /Developers/ })).toHaveAttribute(
      'href',
      '/developers'
    );
    expect(
      screen.getByRole('link', { name: /OpenAPI Contract/ })
    ).toHaveAttribute('href', '/openapi.json');

    expect(screen.getByText('Previous release')).toBeVisible();
    expect(screen.getByRole('link', { name: 'v26.8.0' })).toHaveAttribute(
      'href',
      '/changelog/26.8.0'
    );
    expect(screen.getByText('You are on the latest')).toBeVisible();
    expect(screen.getByRole('link', { name: /All releases/ })).toHaveAttribute(
      'href',
      '/changelog'
    );
  });

  it('drops the latest/breaking pills and links both neighbors on a middle release', async () => {
    await renderVersion('26.8.0');

    expect(screen.queryByText('Current')).not.toBeInTheDocument();
    expect(screen.queryByText('No breaking changes')).not.toBeInTheDocument();
    expect(screen.getAllByText('Removed')).toHaveLength(2);
    expect(screen.getByText('The legacy sidebar flyout.')).toBeVisible();
    expect(screen.getByText('Next release')).toBeVisible();
    expect(screen.getByRole('link', { name: 'v26.9.0' })).toHaveAttribute(
      'href',
      '/changelog/26.9.0'
    );
    expect(screen.getByRole('link', { name: 'v26.7.0' })).toHaveAttribute(
      'href',
      '/changelog/26.7.0'
    );
    expect(screen.queryByText('You are on the latest')).not.toBeInTheDocument();
  });

  it('marks the earliest release without inventing an older link', async () => {
    await renderVersion('26.7.0');

    expect(
      screen.getByText('This is the earliest public release.')
    ).toBeVisible();
    expect(screen.getByText('1 update')).toBeVisible();
  });

  it('emits Article and BreadcrumbList JSON-LD for agents and rich results', async () => {
    const { container } = await renderVersion('26.8.0');
    const types = [
      ...container.querySelectorAll('script[type="application/ld+json"]'),
    ].map(node => JSON.parse(node.textContent ?? '{}')['@type']);
    expect(types).toEqual(['Article', 'BreadcrumbList']);
  });

  it('keeps daily artist date pages free of developer badges and fake v-prefixes', async () => {
    const prevReleases = [...RELEASES];
    const dailyA: ChangelogRelease = {
      version: '2026-12-04',
      kind: 'daily',
      date: '2026-12-04',
      summary: 'Menus close one layer at a time.',
      sections: {
        featured: [],
        added: [],
        changed: [],
        fixed: ['Menus close one layer at a time: Escape closes the menu.'],
        removed: [],
      },
      customerOutcomes: [
        {
          storyId: 'menus-close',
          entryId: 'menus-close',
          slug: 'menus-close',
          aliases: [],
          availability: 'ga',
          prerequisites: [],
          section: 'fixed',
          summary: 'Menus close one layer at a time: Escape closes the menu.',
        },
      ],
    };
    const dailyB: ChangelogRelease = {
      version: '2026-12-09',
      kind: 'daily',
      date: '2026-12-09',
      summary: 'Old waitlist links open profile claim.',
      sections: {
        featured: [],
        added: ['Old waitlist links open profile claim: Opens profile claim.'],
        changed: [],
        fixed: [],
        removed: [],
      },
      customerOutcomes: [
        {
          storyId: 'waitlist-links',
          entryId: 'waitlist-links',
          slug: 'waitlist-links',
          aliases: [],
          availability: 'ga',
          prerequisites: [],
          section: 'added',
          summary:
            'Old waitlist links open profile claim: Opens profile claim.',
        },
      ],
    };
    // Intentionally out of order to prove chronological sorting on neighbors.
    (RELEASES as ChangelogRelease[]).splice(0, RELEASES.length, dailyA, dailyB);
    try {
      await renderVersion('2026-12-04');
      expect(screen.queryByText('No breaking changes')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: /OpenAPI Contract/ })
      ).not.toBeInTheDocument();
      // The day reads as one post: its update is the headline, and the way
      // back and the next day are named in words.
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'Menus close one layer at a time'
      );
      expect(screen.getByRole('link', { name: 'All updates' })).toHaveAttribute(
        'href',
        '/changelog'
      );
      expect(
        screen.getByRole('link', {
          name: /Old waitlist links open profile claim/,
        })
      ).toHaveAttribute('href', '/changelog/2026-12-09');
      const metadata = await generateMetadata({
        params: Promise.resolve({ version: '2026-12-04' }),
      });
      expect(metadata.alternates?.canonical).toMatch(
        /\/changelog\/2026-12-04$/
      );
      expect(screen.queryByText('v2026-12-09')).not.toBeInTheDocument();
    } finally {
      (RELEASES as ChangelogRelease[]).splice(
        0,
        RELEASES.length,
        ...prevReleases
      );
    }
  });

  it('renders release chrome copy from the data layer', async () => {
    expect(CHANGELOG_COPY.release).toEqual({
      breadcrumbLabel: 'Breadcrumb',
      currentBadge: 'Current',
      noBreakingChangesBadge: 'No breaking changes',
      navigationLabel: 'Release navigation',
      earliestRelease: 'This is the earliest public release.',
    });
    await renderVersion('26.9.0');

    expect(
      screen.getByRole('navigation', {
        name: CHANGELOG_COPY.release.breadcrumbLabel,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', {
        name: CHANGELOG_COPY.release.navigationLabel,
      })
    ).toBeInTheDocument();
    expect(screen.getByText(CHANGELOG_COPY.release.currentBadge)).toBeVisible();
    expect(
      screen.getByText(CHANGELOG_COPY.release.noBreakingChangesBadge)
    ).toBeVisible();
  });

  it('replaces a fully withdrawn release with the unpublished notice', async () => {
    editorial.withdrawn.add('26.8.0');
    try {
      await renderVersion('26.8.0');
      expect(screen.getByRole('status')).toHaveTextContent(
        'This update is no longer published.'
      );
      expect(
        screen.queryByText('Composer keeps drafts per thread.')
      ).not.toBeInTheDocument();
    } finally {
      editorial.withdrawn.clear();
    }
  });

  it('calls notFound for unknown versions', async () => {
    await expect(renderVersion('0.0.0')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.notFound).toHaveBeenCalled();
  });

  it('preserves the metadata and static-params contract', async () => {
    const params = await generateStaticParams();
    expect(params).toEqual([
      { version: '26.9.0' },
      { version: '26.8.0' },
      { version: '26.7.0' },
    ]);

    const metadata = await generateMetadata({
      params: Promise.resolve({ version: '26.8.0' }),
    });
    expect(applyRootTitleTemplate(metadata.title)).toBe('Jovie v26.8.0');
    expect(metadata.description).toBe('Chat shell refinements.');
    expect(metadata.alternates).toEqual({
      canonical: 'https://jov.ie/changelog/26.8.0',
    });
    expect(metadata.openGraph).toMatchObject({
      type: 'article',
      publishedTime: '2026-08-09T00:00:00Z',
      images: [
        expect.objectContaining({ url: 'https://jov.ie/og/default.png' }),
      ],
    });
    expect(metadata.twitter).toMatchObject({ card: 'summary_large_image' });

    await expect(
      generateMetadata({ params: Promise.resolve({ version: '0.0.0' }) })
    ).resolves.toEqual({ title: { absolute: 'Jovie' } });
  });
});

it('preserves validated update-feed artwork while the article hero stays matte', async () => {
  const release = RELEASES[0]!;
  const reviewed = {
    ...release,
    customerOutcomes: Object.entries(release.sections).flatMap(
      ([section, entries]) =>
        (entries as readonly string[]).map((summary, index) => ({
          storyId: `${section}-${index}`,
          entryId: `customer-update:${section}-${index}`,
          slug: `update-${section}-${index}`,
          aliases: [],
          summary,
          section: section as keyof typeof release.sections,
          availability: 'unverified' as const,
          prerequisites: [],
        }))
    ),
  };
  const update = parseWhatsNewFeed(
    projectWhatsNew([reviewed], 'https://jov.ie')
  )?.entries[0];
  await renderVersion(release.version);
  expect(
    screen.queryByTestId('changelog-version-hero-photo')
  ).not.toBeInTheDocument();
  expect(update?.hero).toEqual(resolveCustomerChangelogHero(release.version));
  expect(update?.url).toBe('https://jov.ie/changelog/26.9.0');
  const metadata = await generateMetadata({
    params: Promise.resolve({ version: release.version }),
  });
  expect(metadata.alternates?.canonical).toBe(update?.url);
});
