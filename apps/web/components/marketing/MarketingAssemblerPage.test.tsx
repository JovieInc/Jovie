import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PAGE_SPEC_SEED_DEFAULTS } from '@/data/marketing/pageSpecSeeds';
import { MarketingAssemblerPage } from './MarketingAssemblerPage';

vi.mock('@/lib/marketing/loadMarketingPageSpec', () => ({
  loadMarketingPageSpec: vi.fn(
    async (key: string) => PAGE_SPEC_SEED_DEFAULTS[key]
  ),
}));

describe('MarketingAssemblerPage', () => {
  it('renders the page-spec sections for the record key', async () => {
    render(await MarketingAssemblerPage({ recordKey: 'compare' }));
    expect(
      screen.getByRole('heading', { name: 'Compare Jovie' })
    ).toBeInTheDocument();
  });
});
