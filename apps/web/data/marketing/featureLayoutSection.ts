import type { MarketingSection } from './sections';

/**
 * JOV-17951 layouts. Live recipes do not select this section; a page binds
 * a variant explicitly. /smart-links is the first (Tim, 2026-12-27).
 */
export const FEATURE_LAYOUT_SECTION = {
  id: 'feature-layout',
  label: 'Feature Layout',
  requiredInputs: ['headline'],
  optionalInputs: ['body', 'media', 'primaryCta', 'steps'],
  variants: [
    {
      id: 'centered-route',
      layout: 'centered',
      media: 'phone',
      mediaPosition: 'bottom',
      alignment: 'centered',
      chooseWhen:
        'explicit JOV-17951 route opening: words centred, then the link, the phone, and the places; no automatic selection; live pages keep phone, panel, or wide',
      exemplar: { route: '/smart-links', section: 'hero' },
      status: 'active',
    },
    {
      id: 'beside-right',
      layout: 'split',
      media: 'screenshot',
      mediaPosition: 'right',
      alignment: 'left',
      chooseWhen:
        'explicit JOV-17951 Beside: words in columns 1 to 5, product in 6 to 12; no automatic selection',
      status: 'unproven',
    },
    {
      id: 'beside-left',
      layout: 'split',
      media: 'screenshot',
      mediaPosition: 'left',
      alignment: 'left',
      chooseWhen:
        'explicit JOV-17951 Beside flip: product in columns 1 to 7, words in 8 to 12; no automatic selection',
      status: 'unproven',
    },
    {
      id: 'wide-under',
      layout: 'centered',
      media: 'screenshot',
      mediaPosition: 'bottom',
      alignment: 'centered',
      chooseWhen:
        'explicit JOV-17951 Wide: words centred, one product under them; no automatic selection',
      exemplar: { route: '/smart-links', section: 'remembers' },
      status: 'active',
    },
    {
      id: 'over-time',
      layout: 'contained',
      media: 'phone',
      columns: 3,
      density: 'large',
      alignment: 'centered',
      chooseWhen:
        'explicit JOV-17951 Over time: one link, three states, joined by thin lines; no automatic selection',
      exemplar: { route: '/smart-links', section: 'release-day' },
      status: 'active',
    },
    {
      id: 'closing-cover',
      layout: 'full-bleed',
      media: 'illustration',
      alignment: 'centered',
      chooseWhen:
        'explicit JOV-17951 Closing: the release cover far out of focus, words, one button; no automatic selection',
      exemplar: { route: '/smart-links', section: 'cta' },
      status: 'active',
    },
  ],
  defaultVariant: 'beside-right',
  proofClass: 'none',
  audienceLegality: [{ legal: true }],
  illegalAfter: [],
  requiresPrior: ['hero'],
  contentBudgets: [
    {
      slot: 'headline',
      maxCharsDesktop: 64,
      maxCharsMobile: 44,
      overflowStrategy: 'shrink-tier',
    },
    {
      slot: 'body',
      maxCharsDesktop: 220,
      maxCharsMobile: 160,
      overflowStrategy: 'shrink-tier',
    },
  ],
  responsiveContract:
    'beside: stack words above the product below 768px; over-time: three states stack with vertical joins; closing stays full-bleed',
  accessibility: {
    keyboard:
      'closing CTA is a real link or button with a focus ring; state captions are text',
    contrast: 'words over the baked cover meet AA',
    touchTarget: 'CTA ≥44×44 at sm',
    reducedMotion: 'no motion; the cover is an already-baked still',
  },
  component: 'components/marketing/MarketingFeatureSections',
  failureModes: [
    'Selecting a feature-layout variant from a live recipe (live pages do not use this section)',
    'Blurring a release cover in CSS instead of using the baked backdrop',
  ],
  neverUse: [
    'On a live marketing page until that page explicitly binds a feature-layout variant',
  ],
  status: 'approved',
} as const satisfies MarketingSection;
