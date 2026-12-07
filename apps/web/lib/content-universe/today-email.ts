import type { StreamEmailRequest } from '@/lib/email/gateway/policy';
import { escapeHtml } from '@/lib/email/utils';
import { signTodayReview } from './review-token';

const losAngelesClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

export function todayDropDate(now: Date): string | null {
  const parts = losAngelesClock.formatToParts(now);
  const hour = parts.find(part => part.type === 'hour')?.value;
  if (hour === undefined || Number(hour) < 7) return null;
  return parts
    .filter(part => ['year', 'month', 'day'].includes(part.type))
    .map(part => part.value)
    .join('-');
}

interface TodayEmailIdea {
  title: string;
  hook: string;
  whyNow: string;
  series: string;
  documentId: string;
}

interface TodayEmailPhoto {
  /** Short description used as alt text and in the plain-text email. */
  description: string;
  /** Expiring signed URLs for private images. */
  originalThumbnailUrl: URL;
  retouchedThumbnailUrl?: URL;
  /** Recipient-bound links to the review confirmation page. */
  keepUrl: URL;
  passUrl: URL;
}

interface TodayEmailInput {
  recipient: { id: string; email: string };
  laDate: string;
  /** Persisted drop creation time so retries generate identical links. */
  issuedAt: number;
  /** Absolute URL of the scanner-safe review confirmation page. */
  confirmationUrl: URL;
  /** Photos already allocated to this drop, in display order. */
  photos?: readonly TodayEmailPhoto[];
  ideas: readonly [
    TodayEmailIdea,
    TodayEmailIdea,
    TodayEmailIdea,
    TodayEmailIdea,
    TodayEmailIdea,
  ];
}

function renderPhotoCards(photos: readonly TodayEmailPhoto[]) {
  const cards = [];
  for (const photo of photos) {
    if (cards.length === 6) break;
    const {
      description,
      originalThumbnailUrl,
      retouchedThumbnailUrl,
      keepUrl,
      passUrl,
    } = photo;
    const retouchAvailable = retouchedThumbnailUrl?.protocol === 'https:';
    const thumbnailUrl = retouchAvailable
      ? retouchedThumbnailUrl
      : originalThumbnailUrl;
    if (
      thumbnailUrl.protocol !== 'https:' ||
      keepUrl.protocol !== 'https:' ||
      passUrl.protocol !== 'https:'
    ) {
      continue;
    }

    const note = retouchAvailable ? '' : 'Showing the original.';
    cards.push({
      text: [
        description,
        ...(note ? [note] : []),
        `Keep: ${keepUrl.href}`,
        `Pass: ${passUrl.href}`,
      ].join('\n'),
      html: `<td style="width:50%;padding:8px;vertical-align:top">
        <img src="${escapeHtml(thumbnailUrl.href)}" alt="${escapeHtml(description)}" style="display:block;max-width:100%;height:auto;border-radius:12px">
        ${note ? `<p style="font-size:14px">${note}</p>` : ''}
        <a href="${escapeHtml(keepUrl.href)}">Keep</a> &nbsp; <a href="${escapeHtml(passUrl.href)}">Pass</a>
      </td>`,
    });
  }
  return cards;
}

export function buildTodayEmail({
  recipient,
  laDate,
  issuedAt,
  confirmationUrl,
  ideas,
  photos = [],
}: TodayEmailInput): StreamEmailRequest {
  if (confirmationUrl.protocol !== 'https:') {
    throw new Error('Today email review links require HTTPS');
  }
  function reviewUrl(documentId: string, verdict: 'keep' | 'pass'): string {
    const token = signTodayReview(
      { documentId, recipientId: recipient.id, verdict },
      issuedAt
    );
    if (!token) throw new Error('Today email review signing is unavailable');
    const url = new URL(confirmationUrl);
    url.searchParams.set('token', token);
    return url.href;
  }

  const cards = ideas.map(idea => {
    const { title, hook, whyNow, series, documentId } = idea;
    const keepUrl = reviewUrl(documentId, 'keep');
    const passUrl = reviewUrl(documentId, 'pass');
    return {
      text: [
        title,
        series,
        hook,
        whyNow,
        `Keep: ${keepUrl}`,
        `Pass: ${passUrl}`,
      ].join('\n'),
      html: `<div style="border-top:1px solid #888;padding:16px 0">
        <h2 style="margin:0;font-size:18px">${escapeHtml(title)}</h2>
        <p>${escapeHtml(series)}</p>
        <p>${escapeHtml(hook)}</p>
        <p>${escapeHtml(whyNow)}</p>
        <a href="${escapeHtml(keepUrl)}">Keep</a> &nbsp; <a href="${escapeHtml(passUrl)}">Pass</a>
      </div>`,
    };
  });

  const photoCards = renderPhotoCards(photos);
  const photoRows = [];
  for (let index = 0; index < photoCards.length; index += 2) {
    const cells = photoCards.slice(index, index + 2).map(card => card.html);
    photoRows.push(
      `<tr>${cells.join('')}${cells.length === 1 ? '<td></td>' : ''}</tr>`
    );
  }
  const photoHtml = photoRows.length
    ? `
      <h1 style="font-size:22px">Photos</h1>
      <table role="presentation" style="width:100%;table-layout:fixed">${photoRows.join('')}</table>`
    : '';

  return {
    stream: 'transactional',
    consent: { basis: 'artist-request' },
    purpose: 'content-universe-today',
    idempotencyKey: `content-universe-today:${recipient.id}:${laDate}`,
    to: recipient.email,
    subject: 'Today: 5 ideas',
    text: [
      'Scripts',
      ...cards.map(card => card.text),
      ...(photoCards.length
        ? ['Photos', ...photoCards.map(card => card.text)]
        : []),
      'Jovie',
    ].join('\n\n'),
    html: `<div style="max-width:640px;margin:auto;padding:16px;font-family:system-ui,sans-serif">
      <h1 style="font-size:22px">Scripts</h1>
      ${cards.map(card => card.html).join('')}${photoHtml}
      <p>Jovie</p>
    </div>`,
  };
}
