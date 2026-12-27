/**
 * Shared layout for every Jovie email builder (JOV-17955).
 *
 * One column, small logo top left, one sentence-case heading, short body,
 * one pill button and a quiet footer. Colours come from EMAIL_THEME, which
 * reads the design tokens; builders compose these helpers and never write their
 * own colours or chrome.
 *
 * Helpers take raw text and escape it. Parameters named `html` take markup
 * that the caller already built from escaped values or other helpers.
 */

import { APP_NAME } from '@/constants/app';
import { BASE_URL } from '@/constants/domains';
import { getEmailPostalFooterHtml } from './legal-footer';
import {
  CONTENT_WIDTH,
  EMAIL_THEME,
  emailFooterLine,
  FONT_STACK,
  MONO_STACK,
} from './theme';
import { escapeHtml } from './utils';

export { EMAIL_THEME, emailFooterLine } from './theme';

const LOGO_PATH = '/brand/app-icons/jovie-app-icon-192.png';
const light = EMAIL_THEME.light;
const dark = EMAIL_THEME.dark;

export type EmailSender =
  | { kind: 'jovie' }
  | {
      kind: 'artist';
      name: string;
      imageUrl?: string | null;
      /** Avatars are round; release covers stay square. */
      imageShape?: 'circle' | 'square';
    };

export interface EmailLayoutInput {
  /** Document title, usually the subject line. Raw text. */
  title: string;
  /** Who the email comes from. Fan emails come from the artist. */
  sender?: EmailSender;
  alert?: boolean;
  /** One sentence-case heading. Raw text. */
  heading?: string;
  /** Body markup built with the helpers below. */
  bodyHtml: string;
  /** Quiet footer lines, each markup built with emailFooterLine or emailFooterLink. */
  footerHtml?: string[];
  /** Adds the postal address line commercial and fan email needs. */
  postalAddress?: boolean;
  /** Markup placed after the layout, such as an open-tracking pixel. */
  trailingHtml?: string;
}

function emailAssetUrl(path: string): string {
  return `${BASE_URL.replace(/\/$/, '')}${path}`;
}

function themeStyles(): string {
  return `
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    body, .jv-bg { background-color: ${light.background}; }
    a { color: inherit; }
    @media (prefers-color-scheme: dark) {
      body, .jv-bg { background-color: ${dark.background} !important; }
      .jv-text { color: ${dark.text} !important; }
      .jv-secondary { color: ${dark.secondary} !important; }
      .jv-tertiary { color: ${dark.tertiary} !important; }
      .jv-button { background-color: ${dark.buttonBackground} !important; color: ${dark.buttonText} !important; }
    }
    [data-ogsc] .jv-text { color: ${dark.text} !important; }
    [data-ogsc] .jv-secondary { color: ${dark.secondary} !important; }
    [data-ogsc] .jv-tertiary { color: ${dark.tertiary} !important; }
    [data-ogsb] .jv-bg { background-color: ${dark.background} !important; }
    [data-ogsb] .jv-button { background-color: ${dark.buttonBackground} !important; }
    [data-ogsc] .jv-button { color: ${dark.buttonText} !important; }
    @media (max-width: 600px) {
      .jv-container { padding: 32px 20px !important; }
    }
  `;
}

function senderHtml(sender: EmailSender): string {
  if (sender.kind === 'artist') {
    const name = escapeHtml(sender.name);
    const radius = sender.imageShape === 'square' ? '6px' : '9999px';
    const image = sender.imageUrl
      ? `<td style="padding: 0 12px 0 0; vertical-align: middle;" width="40"><img src="${escapeHtml(sender.imageUrl)}" alt="" width="40" height="40" style="display: block; width: 40px; height: 40px; border-radius: ${radius}; object-fit: cover; border: 0;" /></td>`
      : '';
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${image}<td class="jv-text" style="vertical-align: middle; font-family: ${FONT_STACK}; font-size: 15px; line-height: 20px; font-weight: 600; color: ${light.text};">${name}</td></tr></table>`;
  }
  return `<img src="${escapeHtml(emailAssetUrl(LOGO_PATH))}" alt="${escapeHtml(APP_NAME)}" width="28" height="28" style="display: block; width: 28px; height: 28px; border-radius: 7px; border: 0;" />`;
}

// Email clients use conditional comments to select Outlook's VML fallback.
function clientCondition(condition: 'mso' | '!mso') {
  const directive = `if ${condition}`;
  return `<!--[${directive}]>${condition === '!mso' ? '<!-->' : ''}`;
}
const outlookOnly = clientCondition('mso');
const otherClients = clientCondition('!mso');
const endConditional = '<![endif]-->';
const vmlButton = 'v:roundrect';

/** Wraps builder content in the one shared Jovie email layout. */
export function renderEmailLayout(input: EmailLayoutInput): string {
  const sender = input.sender ?? { kind: 'jovie' };
  const heading = input.heading ? emailHeading(input.heading) : '';
  const footerLines = [...(input.footerHtml ?? [])];
  if (sender.kind === 'artist') {
    footerLines.push(emailFooterLine(`Powered by ${APP_NAME}`));
  }
  if (input.postalAddress) {
    footerLines.push(getEmailPostalFooterHtml());
  }
  const footer = footerLines.length
    ? `<tr><td style="padding: 32px 0 0;">${footerLines.join('')}</td></tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(input.title)}</title>
<style>${themeStyles()}</style>
</head>
<body class="jv-bg" style="margin: 0; padding: 0; background-color: ${light.background}; -webkit-text-size-adjust: 100%;">
<table role="presentation" class="jv-bg" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: ${light.background};">
<tr><td align="center">
${outlookOnly}<table role="presentation" width="${CONTENT_WIDTH}" cellpadding="0" cellspacing="0" border="0"><tr><td>${endConditional}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: ${CONTENT_WIDTH}px;">
<tr><td class="jv-container" style="padding: 40px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${input.alert ? '' : `<tr><td style="padding: 0 0 32px;">${senderHtml(sender)}</td></tr>`}
<tr><td style="font-family: ${FONT_STACK};${input.alert ? 'overflow-wrap:anywhere;word-break:break-word;' : ''}">${heading}${input.bodyHtml}</td></tr>
${footer}
</table>
</td></tr>
</table>
${outlookOnly}</td></tr></table>${endConditional}
</td></tr>
</table>
${input.trailingHtml ?? ''}
</body>
</html>`;
}

/**
 * The one sentence-case heading. Use directly only when something, such as a
 * release cover, must sit above it; otherwise pass \`heading\` to the layout.
 */
export function emailHeading(text: string): string {
  return `<h1 class="jv-text" style="margin: 0 0 16px; font-family: ${FONT_STACK}; font-size: 22px; line-height: 28px; font-weight: 600; color: ${light.text};">${escapeHtml(text)}</h1>`;
}

type TextTone = 'primary' | 'secondary';

function toneStyle(tone: TextTone): { className: string; color: string } {
  return tone === 'secondary'
    ? { className: 'jv-secondary', color: light.secondary }
    : { className: 'jv-text', color: light.text };
}

/** A body paragraph. `html` must already be escaped. */
export function emailParagraph(
  html: string,
  options: { tone?: TextTone; size?: 'body' | 'small' } = {}
): string {
  const { className, color } = toneStyle(options.tone ?? 'primary');
  const small = options.size === 'small';
  return `<p class="${className}" style="margin: 0 0 16px; font-family: ${FONT_STACK}; font-size: ${small ? 14 : 16}px; line-height: ${small ? 20 : 24}px; color: ${color};">${html}</p>`;
}

/** A small section label inside the body. Raw text. */
export function emailSubheading(text: string): string {
  return `<h2 class="jv-text" style="margin: 24px 0 8px; font-family: ${FONT_STACK}; font-size: 15px; line-height: 20px; font-weight: 600; color: ${light.text};">${escapeHtml(text)}</h2>`;
}

/** An inline text link. Raw href and label. */
export function emailLink(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="color: inherit; text-decoration: underline;">${escapeHtml(label)}</a>`;
}

/** The one button: black on light, white on dark, pill radius. Raw href and label. */
export function emailButton(href: string, label: string, wide = false): string {
  const safeHref = escapeHtml(href);
  const safeLabel = escapeHtml(label);
  // Outlook's VML pill cannot size to its label, so estimate from its length.
  const outlookWidth = Math.min(CONTENT_WIDTH - 48, label.length * 10 + 48);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="${wide ? 'width:100%;text-align:center;' : 'margin: 8px 0 24px;'}"><tr><td>
${outlookOnly}<${vmlButton} href="${safeHref}" style="height:44px;v-text-anchor:middle;width:${outlookWidth}px;" arcsize="50%" stroke="f" fillcolor="${light.buttonBackground}"><center style="color:${light.buttonText};font-family:Arial,sans-serif;font-size:15px;font-weight:600;">${safeLabel}</center></${vmlButton}>${endConditional}
${otherClients}<a class="jv-button" href="${safeHref}" style="display: ${wide ? 'block' : 'inline-block'}; padding: 12px 24px; border-radius: 9999px; background-color: ${light.buttonBackground}; color: ${light.buttonText}; font-family: ${FONT_STACK}; font-size: 15px; line-height: 20px; font-weight: 600; text-decoration: none;">${safeLabel}</a><!--${endConditional}
</td></tr></table>`;
}

/** A one-time code, large and spaced for reading. Raw code. */
export function emailCode(code: string): string {
  return `<p class="jv-text" style="margin: 8px 0 24px; font-family: ${MONO_STACK}; font-size: 32px; line-height: 40px; font-weight: 600; letter-spacing: 8px; color: ${light.text};">${escapeHtml(code)}</p>`;
}

/** A round profile photo inside the body. Raw src and alt. */
export function emailAvatar(src: string, alt: string): string {
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="64" height="64" style="display: block; width: 64px; height: 64px; margin: 0 0 24px; border-radius: 9999px; object-fit: cover; border: 0;" />`;
}

/** A plain bullet list. Raw item text. */
export function emailList(items: readonly string[]): string {
  const rows = items
    .map(
      item =>
        `<li class="jv-text" style="margin: 0 0 4px; font-family: ${FONT_STACK}; font-size: 16px; line-height: 24px; color: ${light.text};">${escapeHtml(item)}</li>`
    )
    .join('');
  return `<ul style="margin: 0 0 16px; padding: 0 0 0 20px;">${rows}</ul>`;
}

/** Release cover shown whole, never cropped. Raw src and alt. */
export function emailCover(src: string, alt: string): string {
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="${CONTENT_WIDTH - 48}" style="display: block; width: 100%; max-width: ${CONTENT_WIDTH - 48}px; height: auto; margin: 0 0 24px; border: 0; border-radius: 8px;" />`;
}

/** Label and value rows with no border or fill. `valueHtml` must already be escaped. */
export function emailDetails(
  rows: ReadonlyArray<{ label: string; valueHtml: string }>
): string {
  const body = rows
    .map(
      row =>
        `<tr><td class="jv-secondary" style="padding: 4px 16px 4px 0; vertical-align: top; white-space: nowrap; font-family: ${FONT_STACK}; font-size: 14px; line-height: 20px; color: ${light.secondary};">${escapeHtml(row.label)}</td><td class="jv-text" style="padding: 4px 0; vertical-align: top; overflow-wrap: anywhere; font-family: ${FONT_STACK}; font-size: 14px; line-height: 20px; color: ${light.text};">${row.valueHtml}</td></tr>`
    )
    .join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 16px;">${body}</table>`;
}

/** Text that keeps its line breaks, such as a biography. Raw text. */
export function emailPreformatted(text: string): string {
  return `<p class="jv-text" style="margin: 0 0 16px; font-family: ${FONT_STACK}; font-size: 16px; line-height: 24px; white-space: pre-wrap; color: ${light.text};">${escapeHtml(text)}</p>`;
}

/** A quiet footer link line. Raw href and label. */
export function emailFooterLink(href: string, label: string): string {
  return emailFooterLine(emailLink(href, label));
}

/** A hidden 1x1 open-tracking image. Raw src. */
export function emailTrackingPixel(src: string): string {
  return `<img src="${escapeHtml(src)}" width="1" height="1" alt="" style="display: none; width: 1px; height: 1px; border: 0;" />`;
}
