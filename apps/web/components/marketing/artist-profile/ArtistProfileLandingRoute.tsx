// @coverage-via apps/web/tests/unit/marketing/component-registry.test.ts
import { MarketingPageShell } from '@/components/marketing/MarketingPageShell';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import type { LogoPlacement } from '@/data/product-truth/logo-permissions';
import { ArtistProfileLandingPage } from './ArtistProfileLandingPage';
import './ArtistProfileLandingPage.css';

export function ArtistProfileLandingRoute({
  logoPlacement,
  positioningHero,
}: Readonly<{
  logoPlacement: LogoPlacement;
  /** Control-only assignment from canon/positioning-variants.json (live expansion off). */
  positioningHero?: { variantId: string; headline: string } | null;
}>) {
  const copy =
    positioningHero != null
      ? {
          ...ARTIST_PROFILE_COPY,
          hero: {
            ...ARTIST_PROFILE_COPY.hero,
            headline: positioningHero.headline,
          },
        }
      : ARTIST_PROFILE_COPY;

  return (
    <MarketingPageShell
      className='artist-profiles-home-system'
      penContractId={MARKETING_PEN_CONTRACT_IDS.recipe.artistLp}
    >
      <ArtistProfileLandingPage
        copy={copy}
        logoPlacement={logoPlacement}
        positioningVariantId={positioningHero?.variantId ?? null}
      />
    </MarketingPageShell>
  );
}
