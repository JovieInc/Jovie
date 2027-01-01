/**
 * Feature.fm publish-safe claim receipts for /compare/feature-fm (JOV-18212).
 * Kept in its own module so published-claims.ts stays under the size-500 gate.
 */

export const FEATURE_FM_CLAIM_RECEIPTS = {
  'feature-fm.smart-links': {
    id: 'feature-fm.smart-links',
    statement:
      'Feature.fm publishes free smart links for music marketing on feature.fm.',
    evidence: ['https://www.feature.fm/', 'https://www.feature.fm/pricing'],
    owner: 'marketing-architecture' as const,
    verifiedAt: '2027-01-01',
    reviewAfter: '2027-04-01',
  },
  'feature-fm.pre-save': {
    id: 'feature-fm.pre-save',
    statement:
      'Feature.fm publishes Pre-Save Links and plan-limited Pre-Save services.',
    evidence: ['https://www.feature.fm/', 'https://www.feature.fm/pricing'],
    owner: 'marketing-architecture' as const,
    verifiedAt: '2027-01-01',
    reviewAfter: '2027-04-01',
  },
  'feature-fm.bio-links': {
    id: 'feature-fm.bio-links',
    statement:
      "Feature.fm publishes Artist Bio Links described as a single Link in Bio for an artist's content.",
    evidence: ['https://www.feature.fm/', 'https://www.feature.fm/pricing'],
    owner: 'marketing-architecture' as const,
    verifiedAt: '2027-01-01',
    reviewAfter: '2027-04-01',
  },
  'feature-fm.email-collection': {
    id: 'feature-fm.email-collection',
    statement:
      'Feature.fm plans document collecting emails on links, with plan limits on how many emails you can access.',
    evidence: ['https://www.feature.fm/pricing'],
    owner: 'marketing-architecture' as const,
    verifiedAt: '2027-01-01',
    reviewAfter: '2027-04-01',
  },
  'feature-fm.analytics': {
    id: 'feature-fm.analytics',
    statement:
      'Feature.fm publishes Analytics as a product surface on its site.',
    evidence: ['https://www.feature.fm/', 'https://www.feature.fm/pricing'],
    owner: 'marketing-architecture' as const,
    verifiedAt: '2027-01-01',
    reviewAfter: '2027-04-01',
  },
  'feature-fm.plans': {
    id: 'feature-fm.plans',
    statement:
      'Feature.fm publishes Free, Basic Artist, Artist, and Pro Artist plans, including a 7-day Pro Artist trial on paid plans.',
    evidence: ['https://www.feature.fm/pricing'],
    owner: 'marketing-architecture' as const,
    verifiedAt: '2027-01-01',
    reviewAfter: '2027-04-01',
  },
} as const;
