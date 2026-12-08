import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageSpecSections } from '@/components/marketing/page-spec/PageSpecSections';
import { APP_ROUTES } from '@/constants/routes';
import { PAGE_SPEC_SEED_DEFAULTS } from '@/data/marketing/pageSpecSeeds';

describe('CompareIndexPage', () => {
  it('renders the compare hub heading and links to published comparisons', () => {
    render(
      <PageSpecSections sections={PAGE_SPEC_SEED_DEFAULTS.compare.sections} />
    );

    expect(
      screen.getByRole('heading', { name: 'Compare Jovie' })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Linktree' })).toHaveAttribute(
      'href',
      `${APP_ROUTES.COMPARE}/linktree`
    );
    expect(screen.getByRole('link', { name: 'Linkfire' })).toHaveAttribute(
      'href',
      `${APP_ROUTES.COMPARE}/linkfire`
    );
    expect(screen.getByRole('link', { name: 'Pricing' })).toHaveAttribute(
      'href',
      APP_ROUTES.PRICING
    );
    expect(screen.getByRole('link', { name: 'Product' })).toHaveAttribute(
      'href',
      APP_ROUTES.PRODUCT
    );
  });
});
