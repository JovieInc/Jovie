/** Source bindings for the shared split layout and its route-specific owners. */
export const FEATURE_SPLIT_OCCURRENCES = [
  {
    variantId: 'phone-left',
    componentPath: 'apps/web/components/homepage/HomepageSpecSections.tsx',
    rootBinding: "headingId='home-profile'",
  },
  {
    variantId: 'phone-right',
    componentPath: 'apps/web/components/homepage/HomepageSpecSections.tsx',
    rootBinding: "headingId='home-releases'",
  },
  {
    variantId: 'phone-right',
    componentPath:
      'apps/web/components/marketing/artist-profile/ArtistProfileOpinionatedSection.tsx',
    rootBinding: "sectionVariant='phone-right'",
  },
  {
    variantId: 'phone-right',
    componentPath: 'apps/web/components/homepage/HomepageEditorial.tsx',
    rootBinding: "data-marketing-variant='phone-right'",
  },
  {
    variantId: 'phone-left',
    componentPath:
      'apps/web/components/marketing/artist-profile/ArtistProfileLandingPage.tsx',
    rootBinding: "sectionVariant='phone-left'",
  },
  {
    variantId: 'editorial',
    componentPath: 'apps/web/components/homepage/HomepageCertifiedSections.tsx',
    rootBinding: "data-testid='marketing-section-feature-split'",
  },
] as const;
