import retiredMarketingRedirects from './retired-marketing-redirects.json';

export interface RetiredMarketingRedirect {
  readonly source: string;
  readonly destination: string;
  readonly permanent: true;
}

/**
 * Retired marketing routes (JOV-17954). `retired-marketing-redirects.json` is
 * the single list: next.config.js serves each as a permanent (308) redirect,
 * and the cull guard test checks it. JSON keeps it loadable from next.config,
 * Next bundles and Storybook's Vite alike.
 *
 * Every destination is a live page, never another redirect and never a 404.
 * A retired route must not appear in the header, footer, sitemap or app links.
 * /launch, /card, /ai and /engineering stay live: each had real traffic in the
 * 90 days before the cull (JOV-17954 acceptance rule).
 */
export const RETIRED_MARKETING_REDIRECTS: readonly RetiredMarketingRedirect[] =
  retiredMarketingRedirects.map(entry => ({ ...entry, permanent: true }));

function normalizePath(href: string): string {
  const path = href.split(/[?#]/u)[0]?.replace(/\/+$/u, '') ?? '';
  return path === '' ? '/' : path;
}

function sourceMatches(source: string, path: string): boolean {
  const wildcard = /^(.*)\/:[A-Za-z]+\*$/u.exec(source);
  if (!wildcard) return source === path;
  const prefix = wildcard[1] ?? '';
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** The redirect a request path hits first, mirroring next.config order. */
export function findRetiredMarketingRedirect(
  href: string
): RetiredMarketingRedirect | null {
  const path = normalizePath(href);
  return (
    RETIRED_MARKETING_REDIRECTS.find(entry =>
      sourceMatches(entry.source, path)
    ) ?? null
  );
}

/** True when the path permanently redirects because its page was culled. */
export function isRetiredMarketingPath(href: string): boolean {
  return findRetiredMarketingRedirect(href) !== null;
}
