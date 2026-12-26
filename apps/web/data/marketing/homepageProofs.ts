const page = 'apps/web/components/homepage/HomepageSpecSections.tsx';
const editorial = 'apps/web/components/homepage/HomepageEditorial.tsx';
const layouts = 'apps/web/components/marketing/MarketingFeatureLayouts.tsx';

function proof<T extends string>(
  variantId: T,
  componentPath: string,
  rootBinding = `data-marketing-variant='${variantId}'`
) {
  return { variantId, componentPath, rootBinding };
}

export const homepageProofs = {
  hero: proof('left-none', page, 'data-marketing-variant={entry.variant}'),
  editorialHero: proof('left-none', editorial),
  library: proof('phone-right', page, "headingId='home-library'"),
  editorialLibrary: proof('phone-right', editorial),
  pricing: proof('tier-cards-recommended', page),
  close: proof('final-single-claim', layouts),
  editorialClose: proof('final-single-claim', editorial),
  releases: proof('release-rail', page, "headingId='home-links'"),
  editorialReleases: proof('release-rail', editorial),
  audience: proof('product-demo', page, "headingId='home-audience'"),
} as const;
