import type { BrandPack, ClaimViolation } from '../types';

/** Test data only. Facts are stable ids from docs/FEATURE_REGISTRY.md. */
const BANNED: readonly { rule: string; pattern: RegExp; message: string }[] = [
  {
    rule: 'no-numbers-claims',
    pattern: /\b\d[\d,.]*\s*(?:%|x|k\b|m\b|users|artists|fans|streams)/i,
    message: 'No metrics, user counts or results.',
  },
  {
    rule: 'no-guarantees',
    pattern:
      /\b(?:guarantee[sd]?|always|never fails|instantly viral|#1|best)\b/i,
    message: 'No promised outcomes.',
  },
  {
    rule: 'no-testimonials',
    pattern: /["“][^"”]+["”]\s*[-—]/,
    message: 'No testimonials.',
  },
];

export function jovieClaimsCheck(text: string): readonly ClaimViolation[] {
  return BANNED.filter(entry => entry.pattern.test(text)).map(
    ({ rule, message }) => ({ rule, message })
  );
}

export const JOVIE_BRAND_PACK: BrandPack = {
  name: 'Jovie',
  fonts: {
    display: { family: 'Satoshi', weight: 500 },
    text: { family: 'Inter', weight: 400 },
  },
  accent: '#11AFFF',
  photoPool: ['jovie-release-1', 'jovie-release-2'],
  button: { label: 'Claim your profile', hrefKind: 'signup' },
  facts: [
    'smart-link-editing-and-customization',
    'public-profile-pages',
    'auto-sync-from-spotify',
  ],
  claimsCheck: jovieClaimsCheck,
  endSlide: {
    text: 'Jovie',
    background: '#050505',
    color: '#ffffff',
    sizePct: 0.104,
    letterSpacingEm: -0.022,
    weight: 500,
  },
  record: {
    background: '#050505',
    emptyPhotoColor: '#17181c',
    fadeStart: 0.44,
    fadeEnd: 1,
    timeTop: 0.866,
    timeSize: 0.084,
    timeLetterSpacingEm: -0.04,
    linesTop: 0.978,
    lineGap: 0.064,
    lineSize: 0.047,
    valueOffset: 0.205,
    sideMargin: 0.08,
    labelColor: '#a6a7b0',
    valueColor: '#ffffff',
  },
  message: {
    background: '#050505',
    color: '#ffffff',
    sizePct: 0.088,
    maxSizePct: 0.088,
    maxLines: 3,
    lineHeight: 1.22,
    letterSpacingEm: -0.022,
    weight: 500,
  },
  maxRecordLines: 3,
};
