import { APP_NAME, BASE_URL } from '@/constants/app';
import { DOCS_URL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import { isHomepageStartCtaEnabled } from '@/data/homepageStartCta';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { buildSiteLlmsGuidance } from '@/lib/agent/site-llms-guidance';

/** Machine-readable homepage text uses audience framing (JOV-7638); the live hero keeps Pen copy. */
function heroSubheadForMarkdown(subhead: string): string {
  return subhead.replace(/\byour fans\b/i, 'your audience');
}

function toAbsolutePublicUrl(href: string): string {
  if (href.startsWith('https://') || href.startsWith('http://')) {
    return href;
  }
  return `${BASE_URL}${href}`;
}

/**
 * Markdown representation of the public homepage for Accept: text/markdown.
 * It follows the page: the locked headline, the profile and releases
 * chapters, then the close, with the general company definition kept for
 * machine-readable identity. The close matches the HTML page: while public
 * signup is open (Tim, 2026-11-28: "Open direct signup") it is the claim
 * chapter and links straight to signup; only the PUBLIC_SIGNUP_CLOSED kill
 * switch brings back the waitlist close.
 */
function homepageCloseMarkdown(): string {
  const { hero, claim, invite } = HOMEPAGE_EDITORIAL_COPY;
  const liveProfile = `- ${hero.secondaryAction}: ${toAbsolutePublicUrl(hero.secondaryHref)}`;
  if (isHomepageStartCtaEnabled()) {
    const intent = getClaimProfileIntent();
    return `## ${claim.headline}

${claim.subhead}

- ${intent.label}: ${toAbsolutePublicUrl(intent.href)}
${liveProfile}`;
  }
  return `## ${invite.headline}

${invite.subhead}

- Request an invitation: ${toAbsolutePublicUrl(APP_ROUTES.WAITLIST)}
${liveProfile}`;
}

export function buildHomepageMarkdown(): string {
  const { hero, profile, releases } = HOMEPAGE_EDITORIAL_COPY;

  return `# ${hero.headline}

${heroSubheadForMarkdown(hero.subhead)}

${COMPANY_IDENTITY.definition}

## ${profile.headline}

${profile.body}

## ${releases.headline}

${releases.body}

${homepageCloseMarkdown()}

${buildSiteLlmsGuidance()}
## Recovery links

- Home: ${BASE_URL}${APP_ROUTES.HOME}
- About: ${BASE_URL}${APP_ROUTES.ABOUT}
- Support: ${BASE_URL}${APP_ROUTES.SUPPORT}
- Help Center: ${DOCS_URL}/docs
- OpenAPI: ${BASE_URL}/openapi.json
- llms.txt: ${BASE_URL}/llms.txt
- Sitemap: ${BASE_URL}/sitemap.xml

— ${APP_NAME}
`;
}

export function buildNotFoundMarkdown(): string {
  return `# Page not found

That path does not exist on ${APP_NAME}. Recover from one of these public surfaces:

- Home: ${BASE_URL}${APP_ROUTES.HOME}
- When to use ${APP_NAME}: ${BASE_URL}/llms.txt
- ${APP_NAME} developer resources: ${BASE_URL}/llms.txt
- OpenAPI 3.1: ${BASE_URL}/openapi.json
- Public profile API: ${BASE_URL}/api/v1/{username}
- Help Center: ${DOCS_URL}/docs
- Sitemap: ${BASE_URL}/sitemap.xml
- Full site guide: ${BASE_URL}/llms-full.txt
- About: ${BASE_URL}${APP_ROUTES.ABOUT}
- Support: ${BASE_URL}${APP_ROUTES.SUPPORT}
`;
}
