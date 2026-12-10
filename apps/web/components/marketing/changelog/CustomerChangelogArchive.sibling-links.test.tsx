import { fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  type CustomerChangelogEntry,
  groupCustomerChangelogByMonth,
} from '@/lib/customer-changelog';
import {
  auditSiblingLinks,
  type GeoPageContext,
  siblingLinks,
} from '@/lib/seo/geo-certification';
import { siblingPathMatcher } from '@/lib/seo/seo-certify-sweep';
import { CustomerChangelogArchive } from './CustomerChangelogArchive';

const CONTEXT: GeoPageContext = {
  pathname: '/changelog',
  siteOrigin: 'https://jov.ie',
  family: 'other',
  isSiblingPath: siblingPathMatcher(),
};

function entry(id: string, date: string): CustomerChangelogEntry {
  return {
    id: `customer-update:${id}`,
    title: `Published update ${id}`,
    slug: id,
    aliases: [],
    date,
    summary: 'A verified update.',
    category: 'fixed',
    audience: 'artists',
    capabilities: [],
    surfaces: [],
    availability: 'ga',
    prerequisites: [],
    action: null,
    media: null,
    technicalVersion: date,
    explanation: 'A verified update.',
    supporting: [],
    technical: [],
    prominence: 'small',
  };
}

describe('archive date navigation', () => {
  it.each([1, 2])(
    'keeps the GEO contract when a new month starts with %i same-day update(s)',
    sameDayCount => {
      const months = groupCustomerChangelogByMonth([
        ...Array.from({ length: sameDayCount }, (_, i) =>
          entry(`dec-${i}`, '2026-12-04')
        ),
        entry('nov', '2026-11-21'),
      ]);
      const html = renderToStaticMarkup(
        <CustomerChangelogArchive months={months} />
      );

      expect(auditSiblingLinks(html, CONTEXT).status).toBe('passed');
      expect(siblingLinks(html, CONTEXT)).toEqual([
        '/changelog/feed.xml',
        '/changelog/2026-12-04',
        '/changelog/2026-11-21',
      ]);
      expect(html).not.toContain('data-changelog-day="2026-11-21"');
    }
  );

  it('offers the dated archive entry without changing the Load earlier behavior', () => {
    const months = groupCustomerChangelogByMonth([
      entry('dec', '2026-12-04'),
      entry('nov', '2026-11-21'),
      entry('oct', '2026-10-28'),
    ]);
    render(<CustomerChangelogArchive months={months} />);

    expect(
      screen.getByRole('link', {
        name: 'Previous update from November 21, 2026',
      })
    ).toHaveAttribute('href', '/changelog/2026-11-21');
    expect(
      screen.queryByRole('heading', { name: 'November 2026' })
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Load earlier updates' })
    );
    expect(
      screen.getByRole('heading', { name: 'November 2026' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: 'Previous update from October 28, 2026',
      })
    ).toHaveAttribute('href', '/changelog/2026-10-28');

    fireEvent.click(
      screen.getByRole('button', { name: 'Load earlier updates' })
    );
    expect(
      screen.queryByRole('link', { name: /Previous update/ })
    ).not.toBeInTheDocument();
  });

  it('does not create an archive link without a prior published month', () => {
    const { rerender } = render(<CustomerChangelogArchive months={[]} />);
    expect(
      screen.queryByRole('link', { name: /Previous update/ })
    ).not.toBeInTheDocument();

    rerender(
      <CustomerChangelogArchive
        months={groupCustomerChangelogByMonth([entry('dec', '2026-12-04')])}
      />
    );
    expect(
      screen.queryByRole('link', { name: /Previous update/ })
    ).not.toBeInTheDocument();
  });
});
