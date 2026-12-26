/** Source bindings for the homepage and the editorial fallback. */
export const homepageProofs = {
  hero: {
    variantId: 'left-none',
    componentPath: 'apps/web/components/homepage/HomepageSpecSections.tsx',
    rootBinding: 'data-marketing-variant={entry.variant}',
  },
  editorialHero: {
    variantId: 'left-none',
    componentPath: 'apps/web/components/homepage/HomepageEditorial.tsx',
    rootBinding: "data-marketing-variant='left-none'",
  },
  library: {
    variantId: 'phone-right',
    componentPath: 'apps/web/components/homepage/HomepageSpecSections.tsx',
    rootBinding: "headingId='home-library'",
  },
  editorialLibrary: {
    variantId: 'phone-right',
    componentPath: 'apps/web/components/homepage/HomepageEditorial.tsx',
    rootBinding: "data-marketing-variant='phone-right'",
  },
  pricing: {
    variantId: 'tier-cards-recommended',
    componentPath: 'apps/web/components/homepage/HomepageSpecSections.tsx',
    rootBinding: "data-marketing-variant='tier-cards-recommended'",
  },
  close: {
    variantId: 'final-single-claim',
    componentPath: 'apps/web/components/marketing/MarketingFeatureLayouts.tsx',
    rootBinding: "data-marketing-variant='final-single-claim'",
  },
  editorialClose: {
    variantId: 'final-single-claim',
    componentPath: 'apps/web/components/homepage/HomepageEditorial.tsx',
    rootBinding: "data-marketing-variant='final-single-claim'",
  },
  releases: {
    variantId: 'release-rail',
    componentPath: 'apps/web/components/homepage/HomepageSpecSections.tsx',
    rootBinding: "headingId='home-links'",
  },
  editorialReleases: {
    variantId: 'release-rail',
    componentPath: 'apps/web/components/homepage/HomepageEditorial.tsx',
    rootBinding: "data-marketing-variant='release-rail'",
  },
  audience: {
    variantId: 'product-demo',
    componentPath: 'apps/web/components/homepage/HomepageSpecSections.tsx',
    rootBinding: "headingId='home-audience'",
  },
} as const;
