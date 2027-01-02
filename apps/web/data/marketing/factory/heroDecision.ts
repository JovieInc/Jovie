export const HERO_VARIANT_NAMES = [
  'split-link-claim',
  'left-content',
  'left-buttons',
  'centered-homepage',
  'centered-stage',
  'npm-copy',
  'f-layout-desktop-screenshot',
  'mobile-390',
] as const;

export type HeroVariantName = (typeof HERO_VARIANT_NAMES)[number];
export type DesktopHeroVariantName = Exclude<HeroVariantName, 'mobile-390'>;

const CENTERED_STAGE_PICTURES = {
  '/product/command-palette': {
    issue: 'JOV-18227',
    file: 'set-2.jpg',
    panel: 'Search',
  },
  '/product/link-analytics': {
    issue: 'JOV-18226',
    file: 'set-1.jpg',
    panel: 'Link analytics',
  },
  '/pay': {
    issue: 'JOV-18226',
    file: 'pay-crowd-computer.png',
    panel: 'Pay',
  },
  '/artist-notifications': {
    issue: 'JOV-18226',
    file: 'set-1.jpg',
    panel: 'Notifications',
  },
} as const;

type PenHeroVariantContract = {
  readonly variant: Exclude<HeroVariantName, 'centered-stage'>;
  readonly penId: string;
  readonly useWhen: string;
};

export type HeroVariantContract =
  | PenHeroVariantContract
  | {
      readonly variant: 'centered-stage';
      readonly pictures: typeof CENTERED_STAGE_PICTURES;
      readonly useWhen: string;
    };

/** Ordered only for stable snapshots; selection is driven by the typed use case. */
export const HERO_DECISION_TABLE = [
  {
    variant: 'split-link-claim',
    penId: 'xm2iz',
    useWhen: 'claim conversion',
  },
  {
    variant: 'left-content',
    penId: 'WQe2p',
    useWhen: 'informational',
  },
  {
    variant: 'left-buttons',
    penId: 'lnKPH',
    useWhen: 'two actions',
  },
  {
    variant: 'centered-homepage',
    penId: 'OxwR1',
    useWhen: 'homepage only',
  },
  {
    variant: 'centered-stage',
    pictures: CENTERED_STAGE_PICTURES,
    useWhen: 'approved product page with the product below centered copy',
  },
  {
    variant: 'npm-copy',
    penId: 'KhYER',
    useWhen: 'developer audience with a copy-command action',
  },
  {
    variant: 'f-layout-desktop-screenshot',
    penId: 'joK4X',
    useWhen: 'an aha capture exists',
  },
  {
    variant: 'mobile-390',
    penId: 'qENyP',
    useWhen: 'responsive projection only',
  },
] as const satisfies readonly HeroVariantContract[];

export const HERO_PEN_ID_BY_VARIANT = Object.fromEntries(
  HERO_DECISION_TABLE.map(contract => [
    contract.variant,
    'penId' in contract ? contract.penId : null,
  ])
) as Readonly<Record<HeroVariantName, string | null>>;

export const MARKETING_HEADER_DECISION = {
  penId: 'eoUUU',
  instanceCount: 1,
  states: ['docked', 'scrolled'],
} as const;

export type HeroDecisionInput =
  | {
      readonly useCase: 'claim-conversion';
      readonly conversion: 'claim-handle' | 'claim-profile';
    }
  | { readonly useCase: 'informational' }
  | { readonly useCase: 'two-actions'; readonly actionCount: 2 }
  | { readonly useCase: 'homepage'; readonly route: '/' }
  | {
      readonly useCase: 'copy-command';
      readonly audience: 'developer';
      readonly action: 'copy-command';
    }
  | { readonly useCase: 'aha-capture'; readonly captureId: string }
  | {
      readonly useCase: 'responsive-projection';
      readonly viewportWidth: 390;
      readonly sourceVariant: DesktopHeroVariantName;
    };

type RouteHeroDecisionInput =
  | HeroDecisionInput
  | { readonly useCase: 'centered-product' };

function contractFor(variant: HeroVariantName): HeroVariantContract {
  const contract = HERO_DECISION_TABLE.find(item => item.variant === variant);
  if (!contract) throw new Error(`Missing locked hero contract for ${variant}`);
  return contract;
}

export function selectHeroDecision(
  input: HeroDecisionInput,
  pathname?: string
): PenHeroVariantContract;
export function selectHeroDecision(
  input: RouteHeroDecisionInput,
  pathname: string
): HeroVariantContract;
export function selectHeroDecision(
  input: RouteHeroDecisionInput,
  pathname?: string
): HeroVariantContract {
  switch (input.useCase) {
    case 'claim-conversion':
      return contractFor('split-link-claim');
    case 'informational':
      return contractFor('left-content');
    case 'two-actions':
      return contractFor('left-buttons');
    case 'homepage':
      return contractFor('centered-homepage');
    case 'centered-product':
      if (!pathname || !Object.hasOwn(CENTERED_STAGE_PICTURES, pathname)) {
        throw new Error(
          'The centered-stage hero requires an approved picture for this route.'
        );
      }
      return contractFor('centered-stage');
    case 'copy-command':
      return contractFor('npm-copy');
    case 'aha-capture':
      if (!input.captureId.trim()) {
        throw new Error('The F-layout hero requires an aha capture.');
      }
      return contractFor('f-layout-desktop-screenshot');
    case 'responsive-projection':
      return contractFor('mobile-390');
  }
}

/**
 * Code side of each locked variant. `sectionVariantId` is the hero
 * variant id in `MARKETING_SECTIONS` (sections.ts) that route manifests bind;
 * null means the code has no variant for this hero yet and a section
 * request (plan §1c) must build it before a route may select it.
 */
export interface HeroCodeBinding {
  readonly component: 'components/marketing/MarketingHero';
  readonly sectionVariantId: string | null;
  /** How MarketingHero renders it, so a builder knows the target shape. */
  readonly implementation: string;
}

export const HERO_CODE_BINDING_BY_VARIANT = {
  'split-link-claim': {
    component: 'components/marketing/MarketingHero',
    sectionVariantId: 'left-phone',
    implementation:
      'left-aligned split hero with one mode-morphing phone (JOV-14242)',
  },
  'left-content': {
    component: 'components/marketing/MarketingHero',
    sectionVariantId: 'left-none',
    implementation: "shell variant='left', copy only",
  },
  'left-buttons': {
    component: 'components/marketing/MarketingHero',
    sectionVariantId: null,
    implementation:
      "content mode align='left' with primaryCta and secondaryCta",
  },
  'centered-homepage': {
    component: 'components/marketing/MarketingHero',
    sectionVariantId: null,
    implementation:
      "content mode align='center' on / only (JOV-5085 name search)",
  },
  'centered-stage': {
    component: 'components/marketing/MarketingHero',
    sectionVariantId: 'centered-stage',
    implementation: 'centered copy above one product stage',
  },
  'npm-copy': {
    component: 'components/marketing/MarketingHero',
    sectionVariantId: null,
    implementation: 'content mode with a copy-command primary action',
  },
  'f-layout-desktop-screenshot': {
    component: 'components/marketing/MarketingHero',
    sectionVariantId: 'split-screenshot-right',
    implementation: 'content mode with an aha capture as media',
  },
  'mobile-390': {
    component: 'components/marketing/MarketingHero',
    sectionVariantId: null,
    implementation: 'responsive projection of the chosen desktop variant',
  },
} as const satisfies Readonly<Record<HeroVariantName, HeroCodeBinding>>;

/**
 * Code hero variants with no locked counterpart. Routes bound to these
 * converge on a locked variant; the list only shrinks.
 */
export const UNLOCKED_HERO_CODE_VARIANTS = [
  // centered-handle-claim retired from unlocked (unused in route manifest).
  'centered-none',
  // Freed when split-link-claim locked to left-phone (JOV-14242). /pay and
  // /product still bind this until they converge on the locked claim hero.
  'split-claim-card',
] as const;

export function heroVariantForCodeVariant(
  sectionVariantId: string
): HeroVariantName | null {
  const match = HERO_VARIANT_NAMES.find(
    name =>
      HERO_CODE_BINDING_BY_VARIANT[name].sectionVariantId === sectionVariantId
  );
  return match ?? null;
}

export type HeroRouteMismatch =
  /** The manifest hero binding carries no variant id. */
  | 'unbound'
  /** Bound to a code variant with no locked counterpart. */
  | 'unlocked-code-variant'
  /** Bound to a locked variant other than the one the table selects. */
  | 'wrong-variant';

export interface HeroRouteIntent {
  readonly url: string;
  readonly input: RouteHeroDecisionInput;
  readonly why: string;
}

/**
 * The hero job of every active manifest route that renders a hero. The
 * table in `selectHeroDecision` turns each job into exactly one variant.
 */
export const HERO_ROUTE_INTENTS: readonly HeroRouteIntent[] = [
  { url: '/', input: { useCase: 'homepage', route: '/' }, why: 'homepage' },
  {
    url: '/pricing',
    input: { useCase: 'two-actions', actionCount: 2 },
    why: 'primary and secondary pricing CTAs',
  },
  ...['/artist-profiles', '/solutions/*'].map(
    (url): HeroRouteIntent => ({
      url,
      input: { useCase: 'aha-capture', captureId: 'artist-profile-live' },
      why: 'hero mounts the live artist profile as the aha capture',
    })
  ),
  {
    url: '/artist-notifications',
    input: {
      useCase: 'aha-capture',
      captureId: 'artist-notifications-hero-phone',
    },
    why: 'hero mounts the open sign-up sheet as the aha capture',
  },
  {
    url: '/download',
    input: { useCase: 'aha-capture', captureId: 'download-desktop-screenshot' },
    why: 'hero mounts the desktop workspace screenshot as the aha capture',
  },
  {
    url: '/pay',
    input: { useCase: 'aha-capture', captureId: 'pay-hero' },
    why: 'hero mounts the live pay content as the aha capture',
  },
  {
    url: '/product',
    input: { useCase: 'claim-conversion', conversion: 'claim-handle' },
    why: 'hero renders ProductClaimCard',
  },
  {
    url: '/product/utm-links',
    input: { useCase: 'aha-capture', captureId: 'utm-links-share-menu' },
    why: 'hero mounts the Work Share menu as the aha capture',
  },
  {
    url: '/product/command-palette',
    input: {
      useCase: 'aha-capture',
      captureId: 'shared-command-palette',
    },
    why: 'hero mounts the live command palette as the aha capture',
  },
  {
    url: '/product/release-scheduling',
    input: {
      useCase: 'aha-capture',
      captureId: 'release-schedule-fields',
    },
    why: 'hero mounts the live release date and reveal date fields as the aha capture',
  },
  {
    url: '/product/dsp-links',
    input: { useCase: 'aha-capture', captureId: 'dsp-links' },
    why: 'hero mounts the live DSP rows as the aha capture',
  },
  {
    url: '/product/isrc',
    input: { useCase: 'aha-capture', captureId: 'isrc-editor' },
    why: 'hero mounts the live ISRC field as the aha capture',
  },
  {
    url: '/product/link-analytics',
    input: {
      useCase: 'aha-capture',
      captureId: 'release-smart-link-analytics',
    },
    why: 'hero mounts the live smart-link analytics panel as the aha capture',
  },
  {
    url: '/product/pre-save',
    input: { useCase: 'aha-capture', captureId: 'pre-save-countdown' },
    why: 'hero mounts the live countdown as the aha capture',
  },
  {
    url: '/card',
    input: { useCase: 'informational' },
    why: 'planned Card announcement uses text until an approved Wallet capture exists',
  },
  {
    url: '/smart-links',
    input: { useCase: 'aha-capture', captureId: 'smart-links-demo' },
    why: 'hero mounts the live smart-link dial as the aha capture',
  },
  {
    url: '/launch',
    input: { useCase: 'aha-capture', captureId: 'launch-profile-stage' },
    why: 'hero mounts the profile mock as the aha capture',
  },
  ...[
    '/about',
    '/support',
    '/compare',
    '/compare/*',
    '/blog',
    '/blog/category/*',
  ].map(
    (url): HeroRouteIntent => ({
      url,
      input: { useCase: 'informational' },
      why: 'informational route, no hero conversion',
    })
  ),
  {
    url: '/cli',
    input: {
      useCase: 'copy-command',
      audience: 'developer',
      action: 'copy-command',
    },
    why: 'developer page whose first action is installing the CLI',
  },
];

export interface HeroRouteAuditRow {
  readonly url: string;
  readonly observedCodeVariant: string | null;
  readonly observed: HeroVariantName | null;
  readonly expected: HeroVariantName;
  readonly mismatch: HeroRouteMismatch | null;
}

/** Compares each route's bound code hero with the variant the table picks. */
export function auditHeroRoutes(
  boundCodeVariantByUrl: ReadonlyMap<string, string | null>,
  intents: readonly HeroRouteIntent[] = HERO_ROUTE_INTENTS
): readonly HeroRouteAuditRow[] {
  return intents.map(intent => {
    const observedCodeVariant = boundCodeVariantByUrl.get(intent.url) ?? null;
    const observed = observedCodeVariant
      ? heroVariantForCodeVariant(observedCodeVariant)
      : null;
    const expected = selectHeroDecision(intent.input, intent.url).variant;
    let mismatch: HeroRouteMismatch | null = null;
    if (!observedCodeVariant) mismatch = 'unbound';
    else if (!observed) mismatch = 'unlocked-code-variant';
    else if (observed !== expected) mismatch = 'wrong-variant';
    return {
      url: intent.url,
      observedCodeVariant,
      observed,
      expected,
      mismatch,
    };
  });
}

/** A page record's declared hero, from its per-record contract. */
export interface HeroRecordBinding {
  readonly url: string;
  readonly heroVariant: HeroVariantName;
}

/**
 * The hero intent for a concrete pathname: an exact intent wins, else the
 * family wildcard (`/solutions/*`) whose prefix matches one segment.
 */
export function heroIntentForPathname(
  pathname: string,
  intents: readonly HeroRouteIntent[] = HERO_ROUTE_INTENTS
): HeroRouteIntent | null {
  const exact = intents.find(intent => intent.url === pathname);
  if (exact) return exact;
  return (
    intents.find(intent => {
      if (!intent.url.endsWith('/*')) return false;
      const prefix = intent.url.slice(0, -1);
      const rest = pathname.slice(prefix.length);
      return pathname.startsWith(prefix) && rest !== '' && !rest.includes('/');
    }) ?? null
  );
}

export interface HeroRecordAuditRow {
  readonly url: string;
  readonly observed: HeroVariantName;
  /** Null when no hero intent covers the record path. */
  readonly expected: HeroVariantName | null;
  readonly mismatch: 'unbound' | 'wrong-variant' | null;
}

/**
 * Audits each record's declared `heroVariant` against the table's pick for
 * the record's own path. A record with no hero intent is `unbound`.
 */
export function auditRecordHeroes(
  records: readonly HeroRecordBinding[],
  intents: readonly HeroRouteIntent[] = HERO_ROUTE_INTENTS
): readonly HeroRecordAuditRow[] {
  return records.map(record => {
    const intent = heroIntentForPathname(record.url, intents);
    const expected = intent
      ? selectHeroDecision(intent.input, record.url).variant
      : null;
    let mismatch: HeroRecordAuditRow['mismatch'] = null;
    if (!expected) mismatch = 'unbound';
    else if (record.heroVariant !== expected) mismatch = 'wrong-variant';
    return {
      url: record.url,
      observed: record.heroVariant,
      expected,
      mismatch,
    };
  });
}
