import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CustomerChangelogEntry } from '@/lib/customer-changelog';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ChangelogDailyPost } from './ChangelogDailyPost';

const LEAD: CustomerChangelogEntry = {
  id: 'customer-update:release-previews',
  aliases: [],
  title: 'Play release previews right on a profile',
  slug: 'play-release-previews',
  date: '2026-11-03',
  summary: 'Fans can hear a release without leaving the page.',
  category: 'new',
  audience: 'artists',
  capabilities: [],
  surfaces: [],
  availability: 'ga',
  media: null,
  technicalVersion: '2026-11-03',
  explanation: 'Fans can hear a release without leaving the page.',
  supporting: ['Previews start from the release card.'],
  action: null,
  technical: [],
  prominence: 'featured',
};

const FIX: CustomerChangelogEntry = {
  ...LEAD,
  id: 'customer-update:fix-1',
  slug: 'fix-1',
  title: 'Send stays visible with larger text',
  explanation: 'The composer keeps its actions in view at every text size.',
  supporting: [],
  category: 'fixed',
};

describe('ChangelogDailyPost', () => {
  it('reads as one plain post: headline, sentence, date, then the rest', async () => {
    const { container } = render(
      <ChangelogDailyPost
        entries={[LEAD, FIX]}
        older={{ version: '2026-11-01', title: 'Your place is kept' }}
      />
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      LEAD.title
    );
    expect(screen.getByText(LEAD.explanation)).toBeVisible();
    expect(screen.getAllByText('November 3, 2026')[0]).toBeVisible();
    expect(screen.getByRole('link', { name: 'All updates' })).toHaveAttribute(
      'href',
      '/changelog'
    );
    expect(
      screen.getByRole('heading', { name: /Send stays visible/ })
    ).toBeVisible();
    // No paths, versions or stand-in art.
    expect(container).not.toHaveTextContent('/changelog');
    expect(container).not.toHaveTextContent('2026-11-01');
    expect(container.querySelector('img')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('names its neighbors by headline and leaves out a missing one', () => {
    render(
      <ChangelogDailyPost
        entries={[LEAD]}
        older={{ version: '2026-11-01', title: 'Your place is kept' }}
      />
    );
    const links = within(
      screen.getByRole('navigation', { name: 'Release navigation' })
    ).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/changelog/2026-11-01');
    expect(links[0]).toHaveTextContent('Your place is kept');
    expect(screen.queryByText('Also that day')).toBeNull();
  });
});
