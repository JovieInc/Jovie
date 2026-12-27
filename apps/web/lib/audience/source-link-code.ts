import { BASE_URL } from '@/constants/domains';

/** Carries a tracked link's code to our own page, where a fan may join. */
const SOURCE_LINK_PARAM = 'via';
/** A link sent in reply to a comment. The fan was told to tap Get Alerts. */
export const COMMENT_REPLY_SOURCE = 'comment_reply';

export function appendSourceLinkCode(
  destinationUrl: string,
  link: { readonly code: string; readonly sourceType: string }
): string {
  const url = new URL(destinationUrl);
  if (url.origin !== new URL(BASE_URL).origin) return destinationUrl;
  url.searchParams.set(SOURCE_LINK_PARAM, link.code);
  // Show the page instead of hopping to the fan's remembered music service.
  if (link.sourceType === COMMENT_REPLY_SOURCE)
    url.searchParams.set('noredirect', '1');
  return url.toString();
}

/** The tracked link that opened this page, if one did. Browser only. */
export function currentSourceLinkCode(): string | undefined {
  const search = globalThis.location?.search;
  if (!search) return undefined;
  return new URLSearchParams(search).get(SOURCE_LINK_PARAM) ?? undefined;
}
