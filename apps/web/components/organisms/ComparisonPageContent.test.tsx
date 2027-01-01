import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { getComparison, getComparisonSlugs } from '@/content/comparisons';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';
import { ComparisonPageContent } from './ComparisonPageContent';

const data = getComparison('linktree');

if (!data) {
  throw new Error('Missing canonical linktree comparison fixture');
}

describe('ComparisonPageContent', () => {
  it('renders the complete checked-in comparison body', () => {
    const { container } = render(<ComparisonPageContent data={data} />);

    expect(
      container.querySelector('[class~="via-(--color-bg-base)/70"]')
    ).toBeInTheDocument();

    expect(
      screen.getByRole('heading', { level: 1, name: data.heroHeadline })
    ).toBeInTheDocument();
    expect(
      screen.getByAltText(data.heroImage.alt).getAttribute('src')
    ).toContain(encodeURIComponent(data.heroImage.src));

    const table = screen.getByRole('table');
    expect(table.closest('.public-container')).not.toBeNull();
    expect(within(table).getAllByRole('row')).toHaveLength(
      data.features.length + 1
    );
    for (const columnHeader of within(table).getAllByRole('columnheader')) {
      expect(columnHeader).toHaveClass('whitespace-nowrap');
    }
    // The feature name keeps one line. The note under it wraps: a 120-character
    // note on one line pushes both product columns out of view.
    for (const feature of data.features) {
      expect(within(table).getByText(feature.name)).toHaveClass(
        'whitespace-nowrap'
      );
      if (feature.note)
        expect(
          within(table).getByText(feature.note).closest('.whitespace-nowrap')
        ).toBeNull();
    }
    expect(
      screen.getByRole('heading', { level: 2, name: 'The Bottom Line' })
    ).toBeInTheDocument();
    expect(screen.getByText(data.bottomLine)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Claim your profile' })
    ).toHaveAttribute('href', getPublicPriceClaim('free').ctaHref);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    for (const item of data.faq) {
      expect(
        screen.getByRole('heading', { name: item.question })
      ).toBeVisible();
      expect(screen.getByText(item.answer)).toBeVisible();
    }
    expect(screen.getByTestId('marketing-section-faq')).toHaveAttribute(
      'data-layout-contract',
      'visible-faq-answers'
    );
    expect(
      screen.getByRole('link', { name: 'All comparisons' })
    ).toHaveAttribute('href', '/compare');
    expect(screen.getByText(/Last updated:/)).toBeVisible();
    expect(screen.getByText('January 1, 2027').closest('time')).toHaveAttribute(
      'datetime',
      data.revisedAt
    );
    expect(screen.getByTestId('marketing-section-hero')).toHaveAttribute(
      'data-marketing-variant',
      'left-none'
    );
    expect(screen.getByTestId('marketing-section-comparison')).toHaveAttribute(
      'data-marketing-variant',
      'feature-matrix'
    );
    expect(screen.getByTestId('marketing-section-cta')).toHaveAttribute(
      'data-marketing-variant',
      'final-single-claim'
    );
    expect(screen.getByTestId('marketing-section-faq')).toHaveAttribute(
      'data-marketing-variant',
      'objection-handler'
    );
  });

  it('keeps the feature matrix scroll region keyboard focusable', async () => {
    const user = userEvent.setup();
    render(<ComparisonPageContent data={data} />);

    const scrollRegion = screen.getByRole('region', {
      name: `Jovie vs ${data.competitor} feature comparison`,
    });
    expect(scrollRegion).toHaveAttribute('tabindex', '0');
    expect(within(scrollRegion).getByRole('table')).toBeInTheDocument();
    await user.tab();
    scrollRegion.focus();
    expect(scrollRegion).toHaveFocus();
  });

  it('lets keyboard users open sibling comparison links', async () => {
    const user = userEvent.setup();
    render(<ComparisonPageContent data={data} />);

    const hub = screen.getByRole('link', { name: 'All comparisons' });
    hub.focus();
    expect(hub).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(hub).toHaveAttribute('href', '/compare');
  });

  it('never repeats a hero image across the checked-in comparison slugs', () => {
    const slugs = getComparisonSlugs();
    const images = slugs.map(slug => getComparison(slug)?.heroImage.src);

    expect(images).toHaveLength(new Set(images).size);
  });

  it('is shared by the route and deterministic Storybook fixture', () => {
    const routeSource = readFileSync(
      resolve(process.cwd(), 'app/(marketing)/compare/[slug]/page.tsx'),
      'utf8'
    );
    const storySource = readFileSync(
      resolve(
        process.cwd(),
        'components/organisms/ComparisonPageContent.stories.tsx'
      ),
      'utf8'
    );

    expect(routeSource).toContain('<ComparisonPageContent data={data} />');
    expect(routeSource).toContain('buildFaqSchema(data.faq)');
    expect(routeSource).toContain('buildBreadcrumbSchema');
    expect(routeSource).not.toContain('Feature Comparison');
    expect(storySource).toContain("getComparison('linktree')");
    expect(storySource).toContain('component: ComparisonPageContent');
    expect(storySource).toContain("registryId: 'web-027-compare--[slug]'");
  });

  it('records true provenance for the web-027 story sourceSha', () => {
    const storyPath =
      'apps/web/components/organisms/ComparisonPageContent.stories.tsx';
    const storySource = readFileSync(
      resolve(
        process.cwd(),
        'components/organisms/ComparisonPageContent.stories.tsx'
      ),
      'utf8'
    );

    const match = storySource.match(/sourceSha: '([0-9a-f]{40})'/);
    expect(match).not.toBeNull();
    const sourceSha = match?.[1] as string;
    expect(sourceSha).toBe('00895196e53b823bb0311193b4af29f67b8849c1');

    try {
      execFileSync('git', ['cat-file', '-e', `${sourceSha}^{commit}`]);
    } catch {
      expect(
        execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
          encoding: 'utf8',
        }).trim()
      ).toBe('true');
      return;
    }

    expect(() =>
      execFileSync('git', ['merge-base', '--is-ancestor', sourceSha, 'HEAD'])
    ).not.toThrow();

    const storyAtReceipt = execFileSync(
      'git',
      ['show', `${sourceSha}:${storyPath}`],
      { encoding: 'utf8' }
    );
    expect(storyAtReceipt).toContain('export const Web027CompareLinktree');
    expect(storyAtReceipt).toContain("registryId: 'web-027-compare--[slug]'");
  });
});
