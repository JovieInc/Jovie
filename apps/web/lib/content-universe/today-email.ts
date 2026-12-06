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

interface TodayEmailInput {
  recipient: { id: string; email: string };
  laDate: string;
  /** Persisted drop creation time so retries generate identical links. */
  issuedAt: number;
  /** Absolute URL of the scanner-safe review confirmation page. */
  confirmationUrl: URL;
  ideas: readonly [
    TodayEmailIdea,
    TodayEmailIdea,
    TodayEmailIdea,
    TodayEmailIdea,
    TodayEmailIdea,
  ];
}

export function buildTodayEmail({
  recipient,
  laDate,
  issuedAt,
  confirmationUrl,
  ideas,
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

  return {
    stream: 'transactional',
    consent: { basis: 'artist-request' },
    purpose: 'content-universe-today',
    idempotencyKey: `content-universe-today:${recipient.id}:${laDate}`,
    to: recipient.email,
    subject: 'Today: 5 ideas',
    text: ['Scripts', ...cards.map(card => card.text), 'Jovie'].join('\n\n'),
    html: `<div style="max-width:640px;margin:auto;padding:16px;font-family:system-ui,sans-serif">
      <h1 style="font-size:22px">Scripts</h1>
      ${cards.map(card => card.html).join('')}
      <p>Jovie</p>
    </div>`,
  };
}
