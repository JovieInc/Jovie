import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getComparison, getComparisonSlugs } from '@/content/comparisons';
import { comparisonOgImage } from '@/data/marketingOgCards';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';
import { applyRootTitleTemplate } from '@/lib/seo/document-title';

const mocks = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));

import ComparePage, { generateMetadata, generateStaticParams } from './page';

describe('ComparePage', () => {
  it('statically renders every checked-in comparison with corrected claims', async () => {
    for (const slug of getComparisonSlugs()) {
      const data = getComparison(slug);
      if (!data) throw new Error(`Missing comparison fixture ${slug}`);

      const jsx = await ComparePage({ params: Promise.resolve({ slug }) });
      const { unmount } = render(jsx);

      expect(
        screen.getByRole('heading', { level: 1, name: data.heroHeadline })
      ).toBeInTheDocument();
      expect(screen.getByText(data.bottomLine)).toBeInTheDocument();
      expect(screen.getAllByRole('row')).toHaveLength(data.features.length + 1);
      expect(
        screen.getByRole('link', { name: 'Claim my free profile' })
      ).toHaveAttribute('href', getPublicPriceClaim('free').ctaHref);

      unmount();
    }
  });

  it('keeps static params and canonical metadata aligned with the inventory', async () => {
    expect(await generateStaticParams()).toEqual(
      getComparisonSlugs().map(slug => ({ slug }))
    );

    for (const slug of getComparisonSlugs()) {
      const data = getComparison(slug);
      if (!data) throw new Error(`Missing comparison fixture ${slug}`);
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug }),
      });
      expect(applyRootTitleTemplate(metadata.title)).toBe(data.title);
      expect(metadata.alternates?.canonical).toBe(
        `https://jov.ie/compare/${slug}`
      );
    }
  });

  it('gives an unknown slug the one public 404 title, with no robots of its own', async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: 'nope-public-frame' }),
    });

    expect(metadata).toEqual({ title: { absolute: 'Jovie' } });
    expect(metadata.robots).toBeUndefined();
  });

  it('shares each comparison with its own social card', async () => {
    for (const slug of getComparisonSlugs()) {
      const data = getComparison(slug);
      if (!data) throw new Error(`Missing comparison fixture ${slug}`);
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug }),
      });
      expect(metadata.openGraph).toMatchObject({
        title: data.title,
        description: data.metaDescription,
        url: `https://jov.ie/compare/${slug}`,
        type: 'website',
        images: [comparisonOgImage(slug)],
      });
      expect(metadata.twitter).toEqual({
        card: 'summary_large_image',
        images: [comparisonOgImage(slug).url],
      });
    }
  });
});
