import { render, screen } from '@testing-library/react';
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

describe('ChangelogDailyPost certificate', () => {
  it('has one h1 and no accessibility violations with a full day', async () => {
    const { container } = render(<ChangelogDailyPost entries={[LEAD, FIX]} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    await expectNoA11yViolations(container);
  });
});
