/**
 * Build an HTML email signature for an artist's Jovie profile.
 *
 * The output is email-client-safe: table-based layout, inline styles,
 * system font stack, and https-only absolute URLs. A conditional
 * "Get yours at jov.ie" footer is appended when `hideJovieBranding` is false.
 */

import { BASE_URL, HOSTNAME } from '@/constants/domains';
import { EMAIL_THEME, FONT_STACK } from '@/lib/email/theme';
import { viaJovieQuery } from '@/lib/growth/loop-links';

export interface EmailSignatureInput {
  readonly name: string;
  readonly handle: string;
  readonly tagline?: string | null;
  readonly avatarUrl?: string | null;
  /** Set for a virtual profile. A real person carries no label. */
  readonly virtual?: boolean;
  readonly hideJovieBranding?: boolean;
}

export interface BuiltEmailSignature {
  readonly html: string;
  readonly text: string;
}

const AVATAR_PX = 56;
// A real space comes first: Gmail's preview line and Outlook drop the margin,
// and the two words would run together.
const VIRTUAL_PILL =
  ' <span style="display:inline-block;margin-left:3px;padding:0 7px;border-radius:9px;background-color:rgba(128,128,134,.24);font-size:11px;line-height:17px;font-weight:400;vertical-align:1px;">Virtual</span>';
// One grey for light and dark mail. Gmail removes `opacity`.
const QUIET = `color:${EMAIL_THEME.light.secondary};`;
const LINK = 'color:inherit;text-decoration:none;';

const UTM_FOOTER_SUFFIX = viaJovieQuery('email_signature');

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function buildProfileUrl(handle: string): string {
  return `${BASE_URL}/${encodeURIComponent(handle)}`;
}

/**
 * Name, one line, address, beside a round photo.
 *
 * The name sets no colour, so the mail app's own applies in light and dark.
 * Use only styles Gmail keeps (checked Dec 27, 2026 by reading a draft back):
 * it removes `opacity`, `object-fit` and the `background` shorthand.
 */
export function buildEmailSignature(
  input: EmailSignatureInput
): BuiltEmailSignature {
  const name = input.name.trim();
  const handle = input.handle.trim();
  const tagline = input.tagline?.trim() ?? '';
  const avatarUrl =
    input.avatarUrl && isSafeHttpsUrl(input.avatarUrl) ? input.avatarUrl : null;
  const showFooter = input.hideJovieBranding !== true;

  const profileHref = escapeHtml(buildProfileUrl(handle));
  const profileUrlDisplay = `${HOSTNAME}/${handle}`;

  // The name is right beside it, so with images off the photo adds no words.
  const avatarCell = avatarUrl
    ? `<td width="${AVATAR_PX}" style="padding-right:14px;vertical-align:middle;"><a href="${profileHref}" style="text-decoration:none;"><img src="${escapeHtml(avatarUrl)}" width="${AVATAR_PX}" height="${AVATAR_PX}" alt="" style="display:block;border:0;width:${AVATAR_PX}px;height:${AVATAR_PX}px;border-radius:50%;"/></a></td>`
    : '';
  const taglineLine = tagline
    ? `<div style="${QUIET}">${escapeHtml(tagline)}</div>`
    : '';
  const footer = showFooter
    ? `<tr><td colspan="${avatarUrl ? 2 : 1}" style="padding-top:12px;font-size:11px;line-height:16px;"><div style="${QUIET}">Get yours at <a href="${escapeHtml(`${BASE_URL}/start${UTM_FOOTER_SUFFIX}`)}" style="${LINK}">${HOSTNAME}</a></div></td></tr>`
    : '';

  const html = `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="font-family:${FONT_STACK};font-size:13px;line-height:19px;"><tr>${avatarCell}<td style="vertical-align:middle;"><div style="font-size:14px;line-height:20px;font-weight:600;">${escapeHtml(name)}${input.virtual ? VIRTUAL_PILL : ''}</div>${taglineLine}<div style="${QUIET}"><a href="${profileHref}" style="${LINK}">${escapeHtml(profileUrlDisplay)}</a></div></td></tr>${footer}</table>`;

  const text = [
    input.virtual ? `${name} (Virtual)` : name,
    tagline,
    profileUrlDisplay,
    showFooter ? `Get yours at ${HOSTNAME}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return { html, text };
}
