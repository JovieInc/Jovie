import { APP_NAME, BASE_URL } from '@/constants/app';
import type { PublishedClaimId } from '@/content/published-claims';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import {
  buildSiteLlmsResources,
  SITE_LLMS_USAGE,
} from '@/lib/agent/site-llms-guidance';
import { claims } from '@/lib/billing/offer/claims';
import {
  formatPublicPriceDisplay,
  getPublicPriceClaim,
} from '@/lib/billing/offer-truth';

/** Factual families rendered by /llms-full.txt. */
export const LLMS_FULL_TXT_CLAIM_IDS = [
  'jovie.company-identity',
  'jovie.founder',
  'jovie.public-profile',
  'jovie.smart-links',
  'jovie.pre-save',
  'jovie.contact-collection',
  'jovie.fan-notifications',
  'jovie.analytics',
  'jovie.release-workspace',
  'jovie.ai-assistant',
  'jovie.capability-access',
  'jovie.free-profile',
  'jovie.pricing',
  'jovie.technical-stack',
  'jovie.public-developer-access',
  'jovie.childcare-disambiguation',
] as const satisfies readonly PublishedClaimId[];

/** Extended, source-backed AI-readable site documentation. */
export const revalidate = false;
export const dynamic = 'force-static';

export function GET() {
  const freeClaim = getPublicPriceClaim('free');
  const proClaim = getPublicPriceClaim('pro');
  const enterpriseClaim = getPublicPriceClaim('enterprise');
  const content = `# ${APP_NAME} — Full Documentation

> ${APP_NAME} — ${COMPANY_IDENTITY.seoDescription} ${COMPANY_IDENTITY.support}

### Brand Identity

- **Official brand name**: ${APP_NAME} (capitalize the J and spell out "${APP_NAME}")
- **Primary domain**: jov.ie
- **Product scope**: Presence, relationships, and growth for any creator

### Brand Disambiguation

This document describes ${APP_NAME} at jov.ie. The childcare business at jovie.com is a separate, unrelated company.

${COMPANY_IDENTITY.definition}

### Public profiles

- Claimable public profile at jov.ie/username
- Public work, identity, social links, and release links
- Audience capture is included with the free public-profile offer

### Release smart links

- Release smart links with remembered audience platform choice
- A page for an upcoming release counts down to the date and lets people sign up for updates
- ${APP_NAME} does not run native Spotify or Apple Music pre-saves; a pre-save link from a distributor can be added to the profile

### Enrolled release workflows

- Opt-in audience notifications require enrolled access
- Advanced analytics and audience CRM capabilities require enrolled access
- Release planning and its task workspace require enrolled access
- AI-assistant capabilities are in limited testing with enrolled access

### Technical Details

- **Platform**: Next.js web application
- **Authentication**: Self-hosted Better Auth
- **Payments**: Stripe
- **Hosting**: Vercel
- **Database**: PostgreSQL on Neon

### Pricing

- **Free (${formatPublicPriceDisplay(freeClaim)})**: ${freeClaim.note}
- **Jovie Pro (${formatPublicPriceDisplay(proClaim)})**: ${proClaim.note} ${claims(['billing.refund'])}
- **Enterprise (${formatPublicPriceDisplay(enterpriseClaim)})**: ${enterpriseClaim.note} Contact sales.
- Capability maturity and account access remain separate from a feature being described publicly.

### Company history

Tim White started ${APP_NAME}. Read his biography at ${BASE_URL}/about.

### When to use ${APP_NAME}

${SITE_LLMS_USAGE}

## Key pages

- [Homepage](${BASE_URL})
- [About](${BASE_URL}/about)
- [Pricing](${BASE_URL}/pricing)
- [Blog](${BASE_URL}/blog)
- [Support](${BASE_URL}/support)
- [Changelog](${BASE_URL}/changelog)
- [Privacy Policy](${BASE_URL}/legal/privacy)
- [Terms of Service](${BASE_URL}/legal/terms)

${buildSiteLlmsResources({ full: true })}
`;

  return new Response(content, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400',
    },
  });
}
