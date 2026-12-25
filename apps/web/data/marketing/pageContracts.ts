import { APP_ROUTES } from '@/constants/routes';
import {
  getClaimProfileIntent,
  getSmartLinkCreateIntent,
} from '@/data/marketingCtaIntents';
import { PRODUCT_CLAIM_HREF, PRODUCT_COPY } from '@/data/productCopy';
import type { PageCopyScope, PageRecordFamily } from './factory/pageRecord';
import { HOME_MARKETING_HEADER_CTA } from './headerCta';

/**
 * Language scope describes the page's subject, never the visitor's
 * identity. Shared pages support unknown and multi-role visitors.
 * Editorial pages scope terminology to each article/comparison. This is
 * not a capability or publishing permission; those remain with the
 * existing offer/publication contracts.
 * See docs/marketing/LANGUAGE.md before adding or changing
 * customer-facing copy.
 */
export type MarketingCopyScope = PageCopyScope;

export interface MarketingPageContract {
  readonly routeGlob: string;
  readonly url: string;
  readonly copyScope: MarketingCopyScope;
  readonly job: string;
  readonly proof: string;
  readonly successEvent: string;
  readonly primaryCta: {
    readonly href: string;
    readonly label: string;
  };
  /**
   * Family routes whose pages are factory records. The glob contract is only
   * the family fallback: each routed record carries its own contract derived
   * from `record.brief` (factory/pageRecordContract.ts), and consumers
   * resolve `/<family>/<slug>` through it.
   */
  readonly recordFamily?: PageRecordFamily;
}

const START_CTA = {
  href: APP_ROUTES.START,
  label: 'Find yourself',
} as const;

// Open signup (2026-11-09): the homepage's one action is the shared
// claim-profile intent into /start (Tim, 2026-11-12 23:46Z: "Switch it").
const HOME_CLAIM_CTA = HOME_MARKETING_HEADER_CTA;

const CLAIM_PROFILE_CTA = {
  href: getClaimProfileIntent().href,
  label: getClaimProfileIntent().label,
} as const;

export const MARKETING_PAGE_CONTRACTS = {
  '(home)/page.tsx': {
    routeGlob: '(home)/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.HOME,
    job: 'tell the Jovie story and start a profile claim',
    proof: 'the template profile and the real releases workspace',
    successEvent: 'visitor starts a profile claim',
    primaryCta: HOME_CLAIM_CTA,
  },
  '(marketing)/new/page.tsx': {
    routeGlob: '(marketing)/new/page.tsx',
    copyScope: 'music',
    url: APP_ROUTES.LANDING_NEW,
    job: 'explain the release operating system',
    proof: 'homepage v2 system overview and pricing evidence',
    successEvent: 'visitor starts with a release prompt',
    primaryCta: START_CTA,
  },
  '(marketing)/pricing/page.tsx': {
    routeGlob: '(marketing)/pricing/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.PRICING,
    job: 'compare plan value and reduce pricing ambiguity',
    proof: 'published plan terms and supported feature comparison',
    successEvent: 'visitor chooses a plan or starts onboarding',
    primaryCta: START_CTA,
  },
  '(marketing)/artist-profiles/page.tsx': {
    routeGlob: '(marketing)/artist-profiles/page.tsx',
    copyScope: 'music',
    url: APP_ROUTES.ARTIST_PROFILES,
    job: 'show artists how profiles connect music, links, and permissioned fan updates',
    proof: 'profile gallery, capture flow, and conversion sections',
    successEvent: 'artist claims a profile',
    primaryCta: CLAIM_PROFILE_CTA,
  },
  '(marketing)/smart-links/page.tsx': {
    routeGlob: '(marketing)/smart-links/page.tsx',
    copyScope: 'music',
    url: APP_ROUTES.SMART_LINKS,
    job: 'show artists how one release link remembers a fan streaming choice',
    proof:
      'interactive dial across two real release examples and a live Smart Link',
    successEvent: 'artist starts the Smart Link creation path',
    primaryCta: {
      href: getSmartLinkCreateIntent().href,
      label: getSmartLinkCreateIntent().label,
    },
  },
  '(marketing)/artist-profile/page.tsx': {
    routeGlob: '(marketing)/artist-profile/page.tsx',
    copyScope: 'music',
    url: APP_ROUTES.ARTIST_PROFILE_LEGACY,
    job: 'preserve the legacy artist profile landing path',
    proof: 'same profile conversion system as the canonical plural route',
    successEvent: 'artist claims a profile from the alias',
    primaryCta: CLAIM_PROFILE_CTA,
  },
  '(marketing)/solutions/[audience]/page.tsx': {
    routeGlob: '(marketing)/solutions/[audience]/page.tsx',
    // Family fallback only. Each record's brief sets its own scope, audience,
    // and terms (JOV-7283); unknown context stays shared.
    copyScope: 'shared',
    url: '/solutions/*',
    job: 'show each audience the supported workflow for its goal',
    proof: 'profile gallery, capture flow, and conversion sections',
    successEvent: 'visitor claims a profile',
    primaryCta: CLAIM_PROFILE_CTA,
    recordFamily: 'solutions',
  },
  '(marketing)/artist-notifications/page.tsx': {
    routeGlob: '(marketing)/artist-notifications/page.tsx',
    copyScope: 'music',
    url: APP_ROUTES.ARTIST_NOTIFICATIONS,
    job: 'explain listener sign-up on the profile',
    proof: 'sign-up sheet, Audience screen, profile, and release page',
    successEvent: 'artist claims a profile',
    primaryCta: START_CTA,
  },
  '(marketing)/download/page.tsx': {
    routeGlob: '(marketing)/download/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.DOWNLOAD,
    job: 'route visitors to install the app',
    proof: 'platform setup steps and support content',
    successEvent: 'visitor begins the download path',
    primaryCta: START_CTA,
  },
  '(marketing)/pay/page.tsx': {
    routeGlob: '(marketing)/pay/page.tsx',
    copyScope: 'music',
    url: APP_ROUTES.PAY,
    job: 'explain the artist payment surface',
    proof: 'pay landing capability and money-flow copy',
    successEvent: 'visitor starts the pay setup path',
    primaryCta: START_CTA,
  },
  '(marketing)/voice/page.tsx': {
    routeGlob: '(marketing)/voice/page.tsx',
    copyScope: 'shared',
    url: '/voice',
    job: 'describe the voice feature promise',
    proof: 'feature-grid and split-section capability evidence',
    successEvent: 'visitor starts from the voice surface',
    primaryCta: START_CTA,
  },
  '(marketing)/instant-merch/page.tsx': {
    routeGlob: '(marketing)/instant-merch/page.tsx',
    copyScope: 'music',
    url: APP_ROUTES.INSTANT_MERCH,
    job: 'show how artists generate merch concepts quickly',
    proof: 'merch concept preview and workflow steps',
    successEvent: 'visitor starts the merch workflow',
    primaryCta: START_CTA,
  },
  '(marketing)/youtube-thumbnails/page.tsx': {
    routeGlob: '(marketing)/youtube-thumbnails/page.tsx',
    copyScope: 'video',
    url: APP_ROUTES.YOUTUBE_THUMBNAILS,
    job: 'show creators how to package YouTube videos',
    proof: 'paste-channel before/after preview, workflow, and safeguards',
    successEvent: 'visitor pastes a channel and sees three thumbnails',
    primaryCta: START_CTA,
  },
  '(marketing)/product/page.tsx': {
    routeGlob: '(marketing)/product/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.PRODUCT,
    job: 'claim the public page that shows up when people search for you',
    proof: 'unclaimed jov.ie/you claim card with inset Claim action',
    successEvent: 'visitor claims the public page from the product hero',
    primaryCta: {
      href: PRODUCT_CLAIM_HREF,
      label: PRODUCT_COPY.claimCard.cta,
    },
  },
  '(marketing)/product/utm-links/page.tsx': {
    routeGlob: '(marketing)/product/utm-links/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.PRODUCT_UTM_LINKS,
    job: 'build a tracked link on an existing destination',
    proof: 'live UTM builder with source, medium, campaign, and content filled',
    successEvent: 'visitor copies a tracked link',
    primaryCta: START_CTA,
  },
  '(marketing)/product/command-palette/page.tsx': {
    routeGlob: '(marketing)/product/command-palette/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.PRODUCT_COMMAND_PALETTE,
    job: 'filter workspace routes and skills from one search field',
    proof: 'live command palette with registry routes and skills',
    successEvent: 'visitor filters the command palette and commits a command',
    primaryCta: START_CTA,
  },
  '(marketing)/product/release-scheduling/page.tsx': {
    routeGlob: '(marketing)/product/release-scheduling/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.PRODUCT_RELEASE_SCHEDULING,
    job: 'store a future release date as scheduled and hold the public page until the reveal date',
    proof: 'live release date and reveal date fields',
    successEvent: 'visitor sets a release date and a reveal date',
    primaryCta: START_CTA,
  },
  '(marketing)/product/dsp-links/page.tsx': {
    routeGlob: '(marketing)/product/dsp-links/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.PRODUCT_DSP_LINKS,
    job: 'find streaming links for a release and keep the ones that belong',
    proof:
      'captured Spotify, Apple Music and Deezer rows, the Apple Music suggestion, and the paste form',
    successEvent: 'visitor opens a found streaming link',
    primaryCta: START_CTA,
  },
  '(marketing)/product/isrc/page.tsx': {
    routeGlob: '(marketing)/product/isrc/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.PRODUCT_ISRC,
    job: 'store one primary ISRC on a release and one code on each track',
    proof: 'live ISRC field with a release code and a track code',
    successEvent: 'visitor saves a valid ISRC',
    primaryCta: START_CTA,
  },
  '(marketing)/product/link-analytics/page.tsx': {
    routeGlob: '(marketing)/product/link-analytics/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.PRODUCT_LINK_ANALYTICS,
    job: 'show click totals, the recent window, and the top provider for a smart link',
    proof: 'live smart-link analytics panel with a fixed click count',
    successEvent: 'visitor reads the click total and the top provider',
    primaryCta: START_CTA,
  },
  '(marketing)/product/pre-save/page.tsx': {
    routeGlob: '(marketing)/product/pre-save/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.PRODUCT_PRE_SAVE,
    job: 'show a countdown to the release date and save the release into a Spotify library after that date',
    proof: 'live countdown for a dated release',
    successEvent: 'visitor reads the countdown for the fixture release',
    primaryCta: START_CTA,
  },
  '(marketing)/card/page.tsx': {
    routeGlob: '(marketing)/card/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.CARD,
    job: 'explain the planned in-person profile-sharing product and how to get access updates',
    proof:
      'planned Wallet sharing flow and access-update capture; text-led until an approved Wallet depiction is available',
    successEvent:
      'visitor persists or confirms a deduplicated Jovie Card interest request',
    primaryCta: {
      href: `${APP_ROUTES.CARD}#join-the-list`,
      label: 'Join the list',
    },
  },
  '(marketing)/launch/page.tsx': {
    routeGlob: '(marketing)/launch/page.tsx',
    copyScope: 'music',
    url: APP_ROUTES.LAUNCH,
    job: 'explain the release launch system',
    proof: 'release-cycle sections, comparison, and final CTA',
    successEvent: 'visitor starts launch planning',
    primaryCta: START_CTA,
  },
  '(marketing)/about/page.tsx': {
    routeGlob: '(marketing)/about/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.ABOUT,
    job: 'state what Jovie is and why it exists',
    proof: 'company story and FAQ context',
    successEvent: 'visitor continues into the product path',
    primaryCta: START_CTA,
  },
  '(marketing)/values/page.tsx': {
    routeGlob: '(marketing)/values/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.VALUES,
    job: 'show creators the audience outcomes a public profile is built to drive',
    proof:
      'outcome ledger tied to profile capabilities and live product captures',
    successEvent: 'visitor opens the profile gallery or starts a claim',
    primaryCta: START_CTA,
  },
  '(marketing)/support/page.tsx': {
    routeGlob: '(marketing)/support/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.SUPPORT,
    job: 'help visitors find support and answers',
    proof: 'Help Center entry and contact support fallback',
    successEvent: 'visitor resolves a support path',
    primaryCta: START_CTA,
  },
  '(marketing)/cli/page.tsx': {
    routeGlob: '(marketing)/cli/page.tsx',
    copyScope: 'music',
    url: APP_ROUTES.CLI,
    job: 'explain read-only command-line access to public artist data',
    proof: 'documented artist GET commands, FAQ, and policy links',
    successEvent:
      'developer reads the CLI installation and public artist command examples',
    primaryCta: START_CTA,
  },
  '(marketing)/compare/page.tsx': {
    routeGlob: '(marketing)/compare/page.tsx',
    copyScope: 'editorial',
    url: APP_ROUTES.COMPARE,
    job: 'help visitors pick a Jovie comparison that matches their current tool',
    proof: 'published comparison list and fit summaries',
    successEvent: 'visitor opens a relevant comparison page',
    primaryCta: START_CTA,
  },
  '(marketing)/compare/[slug]/page.tsx': {
    routeGlob: '(marketing)/compare/[slug]/page.tsx',
    copyScope: 'editorial',
    url: `${APP_ROUTES.COMPARE}/*`,
    job: 'compare Jovie against a known alternative',
    proof: 'comparison table, FAQ, and fit criteria',
    successEvent: 'visitor chooses whether Jovie fits',
    primaryCta: START_CTA,
  },
  '(marketing)/alternatives/[slug]/page.tsx': {
    routeGlob: '(marketing)/alternatives/[slug]/page.tsx',
    copyScope: 'editorial',
    url: `${APP_ROUTES.ALTERNATIVES}/*`,
    job: 'explain an alternative category and Jovie fit',
    proof: 'category prose, feature grid, and FAQ',
    successEvent: 'visitor starts after evaluating alternatives',
    primaryCta: START_CTA,
  },
  '(marketing)/blog/page.tsx': {
    routeGlob: '(marketing)/blog/page.tsx',
    copyScope: 'editorial',
    url: APP_ROUTES.BLOG,
    job: 'help visitors browse Jovie essays and updates',
    proof: 'blog feed and editorial categories',
    successEvent: 'visitor opens a relevant article',
    primaryCta: START_CTA,
  },
  '(marketing)/blog/category/[slug]/page.tsx': {
    routeGlob: '(marketing)/blog/category/[slug]/page.tsx',
    copyScope: 'editorial',
    url: `${APP_ROUTES.BLOG}/category/*`,
    job: 'help visitors browse a focused editorial category',
    proof: 'category-scoped article feed',
    successEvent: 'visitor opens a relevant category article',
    primaryCta: START_CTA,
  },
  'waitlist/page.tsx': {
    routeGlob: 'waitlist/page.tsx',
    copyScope: 'shared',
    url: APP_ROUTES.WAITLIST,
    job: 'collect public waitlist intent without a retired questionnaire',
    proof: 'splash-B waitlist sign-up shell',
    successEvent: 'visitor submits or confirms waitlist intent',
    primaryCta: {
      href: APP_ROUTES.WAITLIST,
      label: 'Join the waitlist',
    },
  },
} as const satisfies Readonly<Record<string, MarketingPageContract>>;

export type MarketingPageContractRouteGlob =
  keyof typeof MARKETING_PAGE_CONTRACTS;

export const MARKETING_PAGE_CONTRACT_ROUTE_GLOBS = Object.keys(
  MARKETING_PAGE_CONTRACTS
) as readonly MarketingPageContractRouteGlob[];

function matchesContractUrl(pattern: string, pathname: string) {
  if (!pattern.endsWith('/*')) {
    return pattern === pathname;
  }

  const prefix = pattern.slice(0, -2);
  return pathname.startsWith(`${prefix}/`) && pathname.length > prefix.length;
}

export function normalizeMarketingPathname(
  pathname: string | null | undefined
): string | null {
  if (!pathname) return null;

  try {
    const parsed = new URL(pathname, 'https://jovie.local');
    const normalized = parsed.pathname.replace(/\/+$/, '');
    return normalized === '' ? APP_ROUTES.HOME : normalized;
  } catch {
    const normalized = pathname.split(/[?#]/u)[0]?.replace(/\/+$/, '') ?? '';
    return normalized === '' ? APP_ROUTES.HOME : normalized;
  }
}

export function getMarketingPageContractForRouteGlob(
  routeGlob: string
): MarketingPageContract | null {
  if (!Object.hasOwn(MARKETING_PAGE_CONTRACTS, routeGlob)) return null;

  return MARKETING_PAGE_CONTRACTS[routeGlob as MarketingPageContractRouteGlob];
}

export function getMarketingPageContractForPathname(
  pathname: string | null | undefined
): MarketingPageContract | null {
  const normalized = normalizeMarketingPathname(pathname);
  if (!normalized) return null;

  return (
    Object.values(MARKETING_PAGE_CONTRACTS).find(contract =>
      matchesContractUrl(contract.url, normalized)
    ) ?? null
  );
}
