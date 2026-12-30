/**
 * Local and CI runs have no edge geo header, and the consent gate fails closed
 * without one (banner shown, tracking blocked). Default every e2e request to a
 * known non-consent geography (US/TX) so unrelated specs are not covered by the
 * banner. Specs that exercise consent override this per page/context.
 */
export const E2E_DEFAULT_GEO_HEADERS: Record<string, string> = {
  'x-vercel-ip-country': 'US',
  'x-vercel-ip-country-region': 'TX',
};

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/;

/**
 * Marks a run against a deployed site as ours so its visits never count as
 * fans (JOV-16049). `devices['Desktop Chrome']` sends an ordinary Windows
 * Chrome user agent, so without this header the run looks like a person.
 * Local runs send nothing and keep exercising the counting path.
 */
export function syntheticTrafficHeaders(
  baseURL: string | undefined
): Record<string, string> {
  if (!baseURL || LOCAL_HOST.test(new URL(baseURL).hostname)) return {};
  return { 'x-synthetic-monitoring': 'playwright' };
}

export function vercelAutomationHeaders(): {
  readonly active: boolean;
  readonly headers: Record<string, string>;
} {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (secret) {
    throw new Error(
      'Global Vercel bypass headers are forbidden; use the origin-bound cookie bootstrap.'
    );
  }
  return {
    active: false,
    headers: {},
  };
}
