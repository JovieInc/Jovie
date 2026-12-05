import {
  featuredArtistPossessive,
  featuredArtistPossessiveTitle,
  HOMEPAGE_FEATURED_ARTIST,
} from '@/data/demoArtists';
import { HOMEPAGE_INVITE_ANCHOR } from '@/data/homepageInviteAnchor';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';

/**
 * Homepage copy for `/`. ICP agnostic like every general page (MKT-D16;
 * Tim, 2026-11-29: "repeatedly i have insisted the homepage be icp
 * agnoistic"). Headline picked by Tim 2026-11-29 01:16Z on the hero pick page
 * (project message cmsg_01AgKv1abQyxVAdD8PvqKyxsHFUqkLX4tDCMxVECJYfibU),
 * replacing the 2026-11-03 music line. The ICP language check covers this
 * file; there is no homepage exemption.
 *
 * Open signup (2026-11-09; Tim, 2026-11-12 23:46Z: "Switch it"): the page is
 * an editorial story whose actions all enter `/start` with the shared
 * claim-profile intent, ending in the `claim` close. While the
 * `PUBLIC_SIGNUP_CLOSED` kill switch is on, the hero action scrolls to the
 * on-page role waitlist form instead and the close is `invite`. Kill-switch
 * copy speaks waitlist, never invitation (Tim, 2026-11-19): no "Request an
 * invite", no invite-only language — the waitlist reserves your handle.
 *
 * These are the code defaults. The published `marketing-page/home` content
 * record fills the open slots (`lib/content-records/marketing-page.ts`); the
 * headline is locked and has no slot. No prices, plan names or trial terms
 * here: those come from offer truth only. Spec numbers are not copy: they
 * derive from the DSP registry (`components/homepage/v3/home-spec.ts`).
 */

export { HOMEPAGE_INVITE_ANCHOR };

/**
 * Approved homepage "v3" (Tim, 2026-11-08 01:43Z, design-approvals receipt
 * home-canonical-v3). Headlines are single lines (the content record requires
 * it); `HOMEPAGE_HEADLINE_BREAKS` carries where the design breaks each default
 * headline. A published headline that differs wraps naturally.
 */
/** The release on the real release-page capture (`release-deep-end-phone`). */
const HOMEPAGE_CAPTURED_RELEASE = 'The Deep End';

export const HOMEPAGE_EDITORIAL_COPY = {
  seo: {
    title: 'Jovie | Public Profiles and Release Smart Links',
    description:
      'Claim your public profile with Jovie, share your releases with smart links, and give people a way to stay in touch.',
  },
  hero: {
    headline: 'Control how the world sees you.',
    subhead:
      'Claim your name. Jovie makes you easy to reach, for people and for agents.',
    primaryAction: 'Join the waitlist',
    primaryHref: `#${HOMEPAGE_INVITE_ANCHOR}`,
    secondaryAction: 'See a live profile',
    secondaryHref: TIM_WHITE_PROFILE.publicProfilePath,
    note: 'two fields · we email when your spot opens',
    // Names what the real captures show: the releases list and The Deep End.
    windowLabel: `Jovie for Mac: ${featuredArtistPossessive(HOMEPAGE_FEATURED_ARTIST)} Releases list, beside the release page for ${HOMEPAGE_CAPTURED_RELEASE}`,
  },
  /** Chapter index (mono, lowercase, as approved). */
  chapters: ['profile', 'releases', 'waitlist'],
  chaptersLabel: 'On this page',
  profile: {
    headline: 'One name. Found everywhere.',
    body: 'Your profile at jov.ie leads with what matters now: your latest release, your links, and a way for listeners to get updates.',
    rows: [
      { label: 'Leads with now', value: 'Your newest release, first' },
      { label: 'Every service', value: 'One link to wherever they listen' },
      { label: 'Stay close', value: 'Updates only for people who ask' },
    ],
  },
  releases: {
    headline: 'Every release, ready on day one.',
    body: 'Your catalog comes in once. Each release gets its own page with listen links for every service, and your profile always leads with the newest one.',
    catalogLabel: `${featuredArtistPossessiveTitle(HOMEPAGE_FEATURED_ARTIST)} release catalog in Jovie`,
    releasePageLabel: `The release page for ${HOMEPAGE_CAPTURED_RELEASE}`,
    captions: {
      page: {
        title: 'One page per release.',
        body: 'Cover, title and credits up top, the way the release looks everywhere else.',
      },
      services: {
        title: 'Every service, one tap.',
        body: (listen: number) =>
          `Listen links for every service the release is on, from ${listen} supported streaming services.`,
      },
      catalog: {
        title: 'Made from your catalog.',
        body: 'Title, artwork and UPC carry over from your catalog, so every page matches the release.',
      },
    },
  },
  /**
   * 04 claim: the close while public signup is open (Tim, 2026-11-12 23:46Z:
   * "Switch it"). Code-owned: the `cta` record slots were written for the
   * invitation form, so they apply only to `invite` below. The action label
   * and destination come from the shared claim-profile CTA intent.
   */
  claim: {
    chapter: 'claim',
    handleLabel: 'Your handle',
    handlePlaceholder: 'yourname',
    headline: 'Claim your Jovie profile.',
    // The field is a handle, so the copy asks for one first; matching the
    // right person comes next, inside /start (audit F10, 2026-11-29).
    subhead:
      'Start with the handle people type to find you. Your profile is ready when you finish.',
    steps: [
      {
        title: 'Claim your name',
        body: 'The handle people type to find you.',
      },
      {
        title: 'Find yourself',
        body: 'Search your name so Jovie starts from your real work.',
      },
      {
        title: 'Go live',
        body: 'Your profile, built from what you already have.',
      },
    ],
  },
  /** 04 close: the waitlist form, only while `PUBLIC_SIGNUP_CLOSED` is on.
   * Waitlist copy, never invitation copy (Tim, 2026-11-19). */
  invite: {
    headline: 'Your handle is reserved. You’re on the waitlist.',
    subhead:
      'Tell us your role and where to reach you. We’ll email you when your spot opens.',
    roleLabel: 'I’m a',
    action: 'Join the waitlist',
    steps: [
      {
        title: 'Tell us who you are',
        body: 'Under a minute.',
      },
      {
        title: 'We admit from the waitlist',
        body: 'Jovie opens to a small group at a time.',
      },
      {
        title: 'Your spot opens',
        body: 'A link to claim your name and bring in your catalog.',
      },
    ],
  },
} as const;

export const HOMEPAGE_HEADLINE_BREAKS: Readonly<
  Record<string, readonly string[]>
> = {
  [HOMEPAGE_EDITORIAL_COPY.hero.headline]: [
    'Control how the',
    'world sees you.',
  ],
  [HOMEPAGE_EDITORIAL_COPY.profile.headline]: [
    'One name.',
    'Found everywhere.',
  ],
  [HOMEPAGE_EDITORIAL_COPY.releases.headline]: [
    'Every release,',
    'ready on day one.',
  ],
  [HOMEPAGE_EDITORIAL_COPY.invite.headline]: [
    'Your handle is reserved.',
    'You’re on the waitlist.',
  ],
  [HOMEPAGE_EDITORIAL_COPY.claim.headline]: ['Claim your', 'Jovie profile.'],
};
