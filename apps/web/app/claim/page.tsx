import { Button } from '@jovie/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { UpgradeProfilePreview } from '@/components/organisms/billing/UpgradeProfilePreview';
import { CookieBannerSection } from '@/components/organisms/CookieBannerSection';
import { StandaloneProductPage } from '@/components/organisms/StandaloneProductPage';
import { SUPPORT_EMAIL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { requireClaim } from '@/lib/billing/offer/claims';
import {
  formatPublicPriceDisplay,
  getPublicPriceClaim,
} from '@/lib/billing/offer-truth';
import {
  CLAIM_CHECKOUT_HREF,
  type ClaimPageState,
  parseClaimPageState,
} from '@/lib/claim/artist-offer-claim';
import { resolveInitialCookieBannerVisible } from '@/lib/cookies/banner-initial-visibility.server';
import { getRootLayoutChromeState } from '@/lib/demo-recording';
import { HomepageQueryProvider } from '../(home)/HomepageQueryProvider';
import { ClaimArtistSearch } from './ClaimArtistSearch';
import { getProofCodeAction, sendProofAction } from './status/actions';
import { ClaimStatusScreen } from './status/ClaimStatusScreen';
import { readClaimStatus } from './status/claim-status.server';

const PRO_CLAIM = getPublicPriceClaim('pro');
const PRICE_DISPLAY = formatPublicPriceDisplay(PRO_CLAIM);
// /claim shows the whole offer: the free profile AND the paid step (Tim,
// 2026-11-19: never only the paid price). Free sentence comes from offer truth.
const FREE_CLAIM = getPublicPriceClaim('free');

export const metadata: Metadata = {
  // The root layout's title template appends the brand.
  title: 'Claim your artist profile',
  description: `Find or create your artist profile and get ${PRO_CLAIM.displayName} for ${PRICE_DISPLAY}.`,
  alternates: { canonical: APP_ROUTES.CLAIM },
};

interface StateCopy {
  readonly title: string;
  readonly body: string;
  readonly action: { readonly label: string; readonly href: string } | null;
}

const STATE_COPY: Record<Exclude<ClaimPageState, 'status'>, StateCopy> = {
  already_claimed: {
    title: 'Profile Already Claimed',
    body: 'If it is yours, sign in to manage it. Otherwise, search again.',
    action: { label: 'Sign In', href: APP_ROUTES.SIGNIN },
  },
  verification_required: {
    title: 'Verification Required',
    body: `Well-known artists are verified by our team before anyone can claim them. Email ${SUPPORT_EMAIL} from an address tied to the artist and we will confirm ownership first. You will not be charged until then.`,
    action: {
      label: 'Email Support',
      href: `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Artist profile verification')}`,
    },
  },
  already_subscribed: {
    title: `${PRO_CLAIM.displayName} Is Active`,
    body: 'Your subscription is active. Nothing more to pay.',
    action: { label: 'Open Dashboard', href: APP_ROUTES.DASHBOARD },
  },
  checkout_canceled: {
    title: 'Checkout Canceled',
    body: 'You were not charged. Your profile is saved, so you can pick up where you left off.',
    action: { label: 'Resume Checkout', href: CLAIM_CHECKOUT_HREF },
  },
  turned_down: {
    title: "We couldn't confirm it's you",
    body: `You can't buy a Jovie plan because we turned down your claim to this artist profile. If we got it wrong, email ${SUPPORT_EMAIL} and ask us to review it again.`,
    action: {
      label: 'Email Support',
      href: `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Please review my artist claim again')}`,
    },
  },
  unavailable: {
    title: 'Artist Lookup Unavailable',
    body: 'Artist lookup is unavailable right now. Try again in a minute.',
    action: null,
  },
};

export default async function ClaimPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const query = await searchParams;
  const state = parseClaimPageState(query.state);
  // Explicit artist search and claim status/checkout callbacks still own
  // this route. Generic entry and saved pricing links use normal signup.
  if (!query.state && query.claim !== '1') {
    const offer = [FREE_CLAIM, PRO_CLAIM].find(
      candidate => candidate.selfService && candidate.plan === query.plan
    );
    const destination = offer?.ctaHref ?? APP_ROUTES.START;
    const [path, search] = destination.split('?');
    const params = new URLSearchParams(search);
    for (const [name, value] of Object.entries(query)) {
      if (name.startsWith('utm_') && typeof value === 'string')
        params.set(name, value);
    }
    redirect(params.size ? path + '?' + params.toString() : path);
  }
  // Paint the consent card with the HTML: on this thin page it is the largest
  // text, so mounting it after hydration made it the LCP element (~4.5s on the
  // throttled-mobile entry gate, budget 4000ms).
  const showCookieBanner =
    getRootLayoutChromeState().shouldRenderCookieBanner &&
    (await resolveInitialCookieBannerVisible());

  if (state === 'status') {
    const status = await readClaimStatus(query.e);
    return (
      <>
        {showCookieBanner ? <CookieBannerSection initialVisible /> : null}
        <ClaimStatusScreen
          {...status}
          backToSteps={query.step === 'code'}
          preview={
            status.preview ? (
              <UpgradeProfilePreview preview={status.preview} />
            ) : null
          }
          getCodeAction={getProofCodeAction}
          sendProofAction={sendProofAction}
        />
      </>
    );
  }
  return (
    // Top-aligned, not centered: centering re-centers the card each time the
    // search results change height, so the whole card jumps while typing.
    // h-svh makes the page its own scroll container: html and body never
    // scroll here, so a min-height page would clip the card on short phones.
    <StandaloneProductPage
      width='sm'
      className='h-svh sm:pt-24'
      exit={{ label: 'Back To Jovie', href: APP_ROUTES.HOME }}
    >
      {showCookieBanner ? <CookieBannerSection initialVisible /> : null}
      <ClaimOffer state={state} />
    </StandaloneProductPage>
  );
}

function ClaimOffer({
  state,
}: Readonly<{ state: Exclude<ClaimPageState, 'status'> | null }>) {
  const stateCopy = state ? STATE_COPY[state] : null;
  // Another search cannot help an artist we turned down; only support can.
  const canSearch = state !== 'turned_down';
  return (
    <div className='space-y-4' data-testid='claim-page'>
      {stateCopy ? (
        <ContentSurfaceCard data-testid={`claim-state-${state}`}>
          <ContentSectionHeader
            headingLevel={canSearch ? undefined : 'h1'}
            className='px-5 py-4 sm:px-6'
            title={stateCopy.title}
            subtitle={stateCopy.body}
          />
          {stateCopy.action ? (
            <div className='px-5 py-4 sm:px-6'>
              <Button asChild variant='secondary' size='lg'>
                <Link href={stateCopy.action.href}>
                  {stateCopy.action.label}
                </Link>
              </Button>
            </div>
          ) : null}
        </ContentSurfaceCard>
      ) : null}

      {canSearch ? (
        <ContentSurfaceCard className='overflow-hidden'>
          <ContentSectionHeader
            headingLevel='h1'
            className='px-5 py-4 sm:px-6'
            titleClassName='text-base'
            subtitleClassName='mt-1 text-sm leading-5'
            title='Claim Your Artist Profile'
            subtitle={`${FREE_CLAIM.note} ${PRO_CLAIM.displayName} is ${PRICE_DISPLAY}. ${requireClaim('billing.cancel_short')}`}
          />
          <div className='px-5 py-5 sm:px-6'>
            {/* /claim has no layout of its own and the root layout provides no
                QueryClientProvider, so the search hook would throw "No
                QueryClient set" during SSR without this scoped client. */}
            <HomepageQueryProvider>
              <ClaimArtistSearch />
            </HomepageQueryProvider>
          </div>
        </ContentSurfaceCard>
      ) : null}
    </div>
  );
}
