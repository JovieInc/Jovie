import { getMarketingExportImage } from '@/lib/screenshots/registry';

export const HOMEPAGE_ROUND2_MEDIA_VERSION =
  'homepage-round2-media/jov-17142/v1';

/** Percentage crop applied inside the frame (`inset(top right bottom left)`). */
export interface HomepageRound2ImageCrop {
  readonly inset: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
}

export interface HomepageRound2PhoneCard {
  readonly scenarioId: string;
  readonly alt: string;
  readonly crop?: HomepageRound2ImageCrop;
  readonly caption?: string;
}

const receipt = {
  owner: 'Jovie marketing / Tim White',
  rightsPrivacyApproval:
    'founder-owned catalog captures; approved for marketing',
  placeholder: false,
} as const;

export const HOMEPAGE_ROUND2_RELEASE_PHONES = [
  {
    scenarioId: 'release-presave-mobile',
    alt: 'A Jovie release presave page for The Deep End.',
  },
  {
    scenarioId: 'release-landing-mobile',
    alt: 'A Jovie release landing page with streaming listen links.',
  },
  {
    scenarioId: 'tim-white-profile-live-mobile',
    alt: 'A Jovie profile leading with the latest release and listen links.',
  },
  {
    scenarioId: 'tim-white-profile-presave-mobile',
    alt: 'A Jovie profile leading with an upcoming release and presave action.',
  },
] as const satisfies readonly HomepageRound2PhoneCard[];

export const HOMEPAGE_ROUND2_PROFILE_MODULES = [
  {
    scenarioId: 'profile-state-shows-mobile',
    alt: 'A Jovie profile module listing upcoming shows with ticket links.',
    caption: 'Shows, with tickets',
  },
  {
    scenarioId: 'profile-state-capture-mobile',
    alt: 'A Jovie profile updates capture for people who asked to hear more.',
    caption: 'Updates, for people who ask',
  },
  {
    scenarioId: 'tim-white-profile-pay-mobile',
    alt: 'The pay sheet on a Jovie profile, without the blurred avatar above it.',
    caption: 'Tips, in two taps',
    crop: {
      inset: { top: 44, right: 0, bottom: 14, left: 0 },
    },
  },
] as const satisfies readonly HomepageRound2PhoneCard[];

export const HOMEPAGE_ROUND2_EVERY_ASSET = {
  scenarioId: 'design-studio-shell-library-desktop',
  alt: 'The Design Studio library with visualizer, cover and story pack cards.',
  crop: {
    inset: { top: 0, right: 0, bottom: 63, left: 0 },
  },
  ...receipt,
} as const;

export const HOMEPAGE_ROUND2_ASK_JOVIE = {
  scenarioId: 'design-studio-music-ai-command-desktop',
  alt: 'The Design Studio command bar ready to pitch a catalog track.',
  crop: {
    inset: { top: 4.5, right: 23, bottom: 58, left: 37 },
  },
  ...receipt,
} as const;

export function round2MarketingImage(scenarioId: string) {
  return getMarketingExportImage(scenarioId);
}
