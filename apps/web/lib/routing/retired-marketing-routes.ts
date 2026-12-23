import { retiredMarketingRedirects } from './retired-marketing-redirects';

export interface RetiredMarketingRedirect {
  readonly source: string;
  readonly destination: string;
  readonly permanent: true;
}

export const RETIRED_MARKETING_REDIRECTS: readonly RetiredMarketingRedirect[] =
  retiredMarketingRedirects;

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
