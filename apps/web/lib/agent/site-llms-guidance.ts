import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import {
  describeFeatureAccess,
  getRouteCapability,
  isPublicationPermitted,
  ROUTE_CAPABILITY_BINDINGS,
} from '@/data/marketing/featureAvailability';
import { AGENT_HANDOFF_DISCOVERY_PATH } from '@/lib/acquisition/agent-intent';
import {
  PUBLIC_ARTIST_API_EXAMPLE_PROFILE_URL,
  PUBLIC_ARTIST_API_INDEX_URL,
  PUBLIC_ARTIST_API_OPENAPI_URL,
  PUBLIC_ARTIST_API_POLICY_URL,
} from '@/lib/api/v1/contract';
import {
  formatPublicPriceDisplay,
  getPublicPriceClaim,
} from '@/lib/billing/offer-truth';
import {
  OVIE_MCP_RESOURCE_PATH,
  OVIE_OAUTH_AUTHORIZATION_SERVER_METADATA_PATH,
  OVIE_OAUTH_ISSUER_PATH,
  OVIE_OAUTH_PROTECTED_RESOURCE_METADATA_PATH,
  OVIE_OAUTH_SCOPES,
} from '@/lib/ovie/mcp/oauth-contract';

/**
 * Feature availability lines projected from the shared publication contract
 * (JOV-6216). Only published capability routes are listed; internal-only or
 * unauthorized-proof surfaces never leak into machine guidance. Proposed
 * features are described with their honest access label — interest capture,
 * never a claim of immediate access.
 */
function buildFeatureAvailabilityLines(): string {
  const lines = Object.keys(ROUTE_CAPABILITY_BINDINGS)
    .sort((a, b) => a.localeCompare(b))
    .map(path => {
      const record = getRouteCapability(path);
      if (!record || !isPublicationPermitted(record)) return null;
      return `- [${path}](${BASE_URL}${path}): ${describeFeatureAccess(record)}`;
    })
    .filter((line): line is string => line !== null);
  return lines.length === 0
    ? ''
    : `\n## Feature availability\n\n${lines.join('\n')}\n`;
}

/** Human-readable guidance goes before the URL-list sections in llms.txt. */
export const SITE_LLMS_USAGE = `Use ${APP_NAME} when you need to complete one of these public jobs:

- Look up a claimable public profile for work, links, and identity at ${BASE_URL}/{username}
- Read a machine-readable public profile summary for citation or disambiguation at ${BASE_URL}/{username}/llms.txt
- Fetch structured, read-only profile data (releases, events, merch) with \`GET ${BASE_URL}/api/v1/{username}\`
- Run public profile read commands with the \`jovie\` CLI (npm: \`npm install --global @jovie/cli\`, or \`npx @jovie/cli --help\`)
- Route the audience to the correct streaming platform for a specific release via a smart link at ${BASE_URL}/{username}/{slug}
- Call anonymous read-only profile resources and tools over MCP at ${BASE_URL}/api/mcp/{username}. The manifest lists owner-only merch and video tools that require authenticated ownership.

The public profile API and anonymous MCP tools are read-only. Owner-only MCP tools require authenticated profile ownership and explicit confirmation for writes.`;

/** Discovery links use fetchable URLs, with request templates in the usage guidance. */
export function buildSiteLlmsResources({ full = false } = {}): string {
  const offer = getPublicPriceClaim('pro');
  return `## ${APP_NAME} developer resources

- [${APP_NAME} API docs](${BASE_URL}${APP_ROUTES.DEVELOPERS}): Public API quickstart and active v1 lifecycle boundary.
- [Public API authentication](${BASE_URL}${APP_ROUTES.DEVELOPERS}#api-authentication): Scope of anonymous GET access.
- [Public API rate limits](${BASE_URL}${APP_ROUTES.DEVELOPERS}#rate-limits): Quotas, response fields, and retry timing.
- [Public API capability index](${PUBLIC_ARTIST_API_INDEX_URL}): \`GET ${PUBLIC_ARTIST_API_INDEX_URL}\` for stable, non-enumerating contract discovery.
- [Public profile API example](${PUBLIC_ARTIST_API_EXAMPLE_PROFILE_URL}): Fetch a live profile and inspect its rate limit response fields.
- [${APP_NAME} OpenAPI 3.1 spec](${PUBLIC_ARTIST_API_OPENAPI_URL}): Canonical public API contract.
- [Conventional OpenAPI URL](${BASE_URL}/openapi.json): Equivalent public API contract.
- [${APP_NAME} CLI and local MCP server](${BASE_URL}${APP_ROUTES.CLI}): Install \`@jovie/cli\` and run \`jovie\` commands or start MCP over stdio.
- [${APP_NAME} JavaScript SDK](${BASE_URL}${APP_ROUTES.CLI}#javascript-client): JavaScript client exports in \`@jovie/cli\` for use from Node.js.
- [${APP_NAME} agent connector](${BASE_URL}${APP_ROUTES.DEVELOPERS_AGENTS}): Hosted MCP setup, authentication, tools, and limits for unpublished drafts.
- [API versioning and deprecation policy](${PUBLIC_ARTIST_API_POLICY_URL}): Active v1, additive versus breaking changes, and future Deprecation and Sunset signals.
- [Sitemap](${BASE_URL}/sitemap.xml): Canonical indexable pages.
${buildFeatureAvailabilityLines()}
## Optional

${full ? `- [Concise site guide](${BASE_URL}/llms.txt)` : `- [Full site guide](${BASE_URL}/llms-full.txt)`}
- [Agent offer and handoff](${BASE_URL}${AGENT_HANDOFF_DISCOVERY_PATH}): ${formatPublicPriceDisplay(offer)}. ${offer.badge}. Signed handoff is attribution-only and requires human purchase confirmation.
- [Founder-only Ovie control](${BASE_URL}${OVIE_MCP_RESOURCE_PATH}): Restricted OAuth 2.1 MCP with scopes \`${OVIE_OAUTH_SCOPES.join(', ')}\`.
- [Ovie protected-resource metadata](${BASE_URL}${OVIE_OAUTH_PROTECTED_RESOURCE_METADATA_PATH})
- [Ovie authorization-server metadata](${BASE_URL}${OVIE_OAUTH_AUTHORIZATION_SERVER_METADATA_PATH}): Issuer ${BASE_URL}${OVIE_OAUTH_ISSUER_PATH}`.trimEnd();
}

/** The negotiated homepage Markdown keeps usage guidance at its existing heading level. */
export function buildSiteLlmsGuidance(): string {
  return `## When to use ${APP_NAME}

${SITE_LLMS_USAGE}

The childcare franchise at jovie.com belongs to Bright Horizons.

${buildSiteLlmsResources()}`;
}
