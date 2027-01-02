import { describe, expect, it } from 'vitest';
import { getComparison, getComparisonSlugs } from '@/content/comparisons';
import {
  PUBLISHED_CLAIM_RECEIPTS,
  type PublishedClaimId,
} from '@/content/published-claims';
import { PAGE_SPEC_SEED_DEFAULTS } from '@/data/marketing/pageSpecSeeds';
import { MARKETING_FOOTER_COLUMNS } from '@/data/marketingFooterColumns';
import {
  type ComparePageSeoInput,
  validateComparePageSeo,
} from '@/lib/seo/compare-inbound-ratchet';

function boundClaimIds(slug: string): readonly PublishedClaimId[] {
  const data = getComparison(slug);
  if (!data) throw new Error(`Missing comparison ${slug}`);
  return [
    ...data.claimIds,
    ...data.features.flatMap(feature => feature.claimIds),
    ...data.faq.flatMap(item => item.claimIds),
  ];
}

function claimsHaveSources(claimIds: readonly PublishedClaimId[]): boolean {
  return claimIds.every(id => {
    const receipt = PUBLISHED_CLAIM_RECEIPTS[id];
    return (
      Boolean(receipt) &&
      receipt.evidence.length > 0 &&
      receipt.evidence.every(url => url.startsWith('https://'))
    );
  });
}

function liveComparePages(): ComparePageSeoInput[] {
  const footerHrefs = new Set(
    MARKETING_FOOTER_COLUMNS.flatMap(column =>
      column.links.map(link => link.href)
    )
  );
  const hubHrefs = new Set(
    PAGE_SPEC_SEED_DEFAULTS.compare.sections.flatMap(section =>
      'items' in section
        ? section.items.map(item => ('href' in item ? item.href : null))
        : []
    )
  );

  return getComparisonSlugs().map(slug => {
    const data = getComparison(slug);
    if (!data) throw new Error(`Missing comparison ${slug}`);
    const claimIds = boundClaimIds(slug);
    return {
      slug,
      title: data.title,
      claimIds,
      linkedFromCompareHub: hubHrefs.has(`/compare/${slug}`),
      linkedFromFooter: footerHrefs.has('/compare'),
      claimsHaveSources: claimsHaveSources(claimIds),
    };
  });
}

describe('compare inbound SEO ratchet (JOV-18212)', () => {
  it('requires every live compare page to be linked, titled under 60 chars, and sourced', () => {
    expect(validateComparePageSeo(liveComparePages())).toEqual([]);
  });

  it('fails an orphan compare page with no hub inbound link', () => {
    const pages = liveComparePages();
    const orphan: ComparePageSeoInput = {
      slug: 'orphan-tool',
      title: 'Jovie vs Orphan Tool for indie artists',
      claimIds: ['jovie.public-profile'],
      linkedFromCompareHub: false,
      linkedFromFooter: true,
      claimsHaveSources: true,
    };

    const issues = validateComparePageSeo([...pages, orphan]);
    expect(issues.some(issue => issue.code === 'compare-orphan-hub')).toBe(
      true
    );
    expect(
      issues.find(issue => issue.code === 'compare-orphan-hub')?.message
    ).toContain('/compare/orphan-tool');
  });

  it('fails when the marketing footer drops the compare hub link', () => {
    const pages = liveComparePages().map(page => ({
      ...page,
      linkedFromFooter: false,
    }));

    expect(
      validateComparePageSeo(pages).some(
        issue => issue.code === 'compare-missing-footer-hub'
      )
    ).toBe(true);
  });

  it('fails titles over 60 characters and missing claim sources', () => {
    const issues = validateComparePageSeo([
      {
        slug: 'long-title',
        title:
          'Jovie vs a competitor with a title that is deliberately too long for SEO',
        claimIds: ['missing.claim'],
        linkedFromCompareHub: true,
        linkedFromFooter: true,
        claimsHaveSources: false,
      },
    ]);

    expect(issues.map(issue => issue.code).sort()).toEqual([
      'compare-claims-missing-sources',
      'compare-title-too-long',
    ]);
  });
});
