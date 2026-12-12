import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PAGE_SPEC_SEED_DEFAULTS } from '@/data/marketing/pageSpecSeeds';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MarketingAssemblerPage } from './MarketingAssemblerPage';

vi.mock('@/lib/marketing/loadMarketingPageSpec', () => ({
  loadMarketingPageSpec: vi.fn(
    async (key: string) => PAGE_SPEC_SEED_DEFAULTS[key]
  ),
}));

describe('MarketingAssemblerPage', () => {
  it('renders the page-spec sections for the record key', async () => {
    const { container } = render(
      await MarketingAssemblerPage({ recordKey: 'compare' })
    );
    expect(
      screen.getByRole('heading', { name: 'Compare Jovie' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
