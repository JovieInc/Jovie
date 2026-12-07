const RESERVED_PATHS = new Set([
  'account',
  'accounts',
  'admin',
  'api',
  'auth',
  'callback',
  'checkout',
  'creator',
  'creators',
  'dashboard',
  'discover',
  'explore',
  'feed',
  'help',
  'home',
  'legal',
  'login',
  'logout',
  'oauth',
  'privacy',
  'pro',
  'register',
  'search',
  'settings',
  'shows',
  'signin',
  'sign-in',
  'signout',
  'sign-out',
  'signup',
  'sign-up',
  'sso',
  'support',
  'terms',
  'verify',
]);

export function isSubsUrl(url: string): boolean {
  try {
    return /(?:^|\.)subs\.com\.?$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** Check the entered path before URL normalization can collapse invalid segments. */
export function normalizeSubsProfile(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length > 2048 || /[\s\\]|%(?:00|09|0a|0d)/i.test(trimmed))
    return null;

  const match =
    /^(?:https:\/\/)?(?:www\.)?subs\.com\/([a-z0-9][a-z0-9._-]*)\/?(?:[?#].*)?$/i.exec(
      trimmed
    );
  const username = match?.[1].toLowerCase();
  if (!username || RESERVED_PATHS.has(username)) return null;

  const parsed = new URL(
    /^https:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  );
  for (const key of parsed.searchParams.keys()) {
    if (!/^(?:utm_[a-z_]+|fbclid|gclid|ref|source)$/i.test(key)) return null;
  }
  return `https://subs.com/${username}`;
}
