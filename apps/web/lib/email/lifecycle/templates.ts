import { claim } from '@/lib/billing/offer/claims';
import { cleanArtistName, greetingName } from '@/lib/founder-welcome/email';
import {
  emailButton,
  emailCode,
  emailCover,
  emailDetails,
  emailFooterLine,
  emailFooterLink,
  emailLink,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { getEmailPostalFooterText } from '../legal-footer';
import { escapeHtml } from '../utils';

export const subjects = {
  confirm: 'Your page is ready. Is it you?',
  checkout: 'Still want Jovie Pro?',
  share: 'Your page is ready for visitors',
  fan: 'Your first fan just joined',
  week: 'Your first week',
};
export type Purpose = keyof typeof subjects | 'founder';
export interface Content {
  name: string | null;
  artistId?: string | null;
  release?: {
    title: string;
    date: Date | null;
    artwork: string | null;
    artistIds: string[];
    precision: unknown;
  };
  code?: string | null;
  price?: string;
  visits: number;
  taps: number;
  fans: number;
  source?: string | null;
  live: boolean;
  paid: boolean;
}

export function founderNote(data: Content, now: Date) {
  const hi = `Hi ${greetingName(data.name) ?? 'there'},`;
  const note = (subject: string, ...lines: string[]) => ({
    subject,
    text: [hi, ...lines, 'Tim'].join('\n\n'),
  });
  if (data.paid)
    return note(
      'thank you',
      "I'm Tim. I started Jovie, and I saw you went Pro yesterday. Thank you.",
      'Was there one thing that made you say yes? One line is plenty.'
    );
  if (!data.live)
    return note(
      'did something get in your way?',
      "I'm Tim. I started Jovie. You got partway through your page yesterday and stopped.",
      'Did something get in your way? One line is plenty. I read every reply, and I fix what I can.'
    );
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(now.getUTCFullYear() - 1);
  const date =
    data.artistId &&
    data.release?.artistIds.includes(data.artistId) &&
    data.release.precision === 'day'
      ? data.release.date
      : null;
  const title = cleanArtistName(data.release?.title ?? null);
  const intro =
    title && date && date <= now && date > cutoff
      ? `${title} came out in ${date.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })}, and `
      : '';
  return note(
    'your Jovie page',
    "I'm Tim. I started Jovie, and I'm a DJ and producer too.",
    `I saw ${intro}your page went up yesterday. Did it turn out how you hoped?`,
    'A yes or a no is plenty. I read every reply.'
  );
}

export function lifecycleEmail(
  id: keyof typeof subjects,
  data: Content,
  url: string,
  unsubscribe: string
) {
  const subject = subjects[id];
  const name = greetingName(data.name);
  const hi = `Hi ${name ?? 'there'},`;
  const text: string[] = [];
  const html: string[] = [];
  function add(line: string, markup: string) {
    text.push(line);
    html.push(markup);
  }
  function paragraph(line: string, small = false) {
    add(
      line,
      emailParagraph(
        escapeHtml(line),
        small ? { tone: 'secondary', size: 'small' } : {}
      )
    );
  }
  function button(label: string) {
    add(`${label}: ${url}`, emailButton(url, label));
  }
  const artwork = data.release?.artwork;
  if (
    artwork?.startsWith('https://') &&
    ['confirm', 'share', 'fan'].includes(id)
  )
    html.push(emailCover(artwork, data.release?.title ?? ''));
  switch (id) {
    case 'confirm':
      if (!data.code) throw new Error('Missing proof code');
      paragraph(
        `${hi} your page is built, and only you can see it. Paste this code in your Spotify or Instagram bio, and we can make it public.`
      );
      add(data.code, emailCode(data.code));
      button("I've added it");
      paragraph('Leave it there until we email you.', true);
      break;
    case 'checkout': {
      const cancellation = claim('billing.cancel_email');
      paragraph(
        `${hi} you got to the last step of Jovie Pro and didn't finish. ${claim('billing.checkout_unfinished')}`
      );
      if (data.price && cancellation)
        paragraph(`Pro is ${data.price} a month. ${cancellation}`);
      button('Finish checkout');
      paragraph('Not for you? Your free page is still yours.', true);
      break;
    }
    case 'share':
      paragraph(
        `${hi} your page has been public for three days, and nobody has opened it yet. Put this link in your Instagram bio so fans can find it.`
      );
      add(url, emailParagraph(emailLink(url, url.replace(/^https:\/\//, ''))));
      button('See your page');
      break;
    case 'fan':
      paragraph(
        `Someone opened your page${name ? ', ' + name + ',' : ''} and joined your fan list.`
      );
      button('See your fans');
      break;
    case 'week': {
      const rows = Object.entries({
        Visits: data.visits,
        'Song taps': data.taps,
        'Fans joined': data.fans,
      }).map(([label, count]) => ({
        label,
        valueHtml: count.toLocaleString('en-US'),
      }));
      add(
        rows.map(r => r.label + ': ' + r.valueHtml).join('\n'),
        emailDetails(rows)
      );
      if (data.source) paragraph(`Most people came from ${data.source}.`);
      button('See the details');
      break;
    }
  }
  const reason = 'You get this because you started a Jovie page.';
  return {
    subject,
    text:
      [...text, reason, 'Unsubscribe: ' + unsubscribe].join('\n\n') +
      getEmailPostalFooterText(),
    html: renderEmailLayout({
      title: subject,
      heading: subject,
      bodyHtml: html.join(''),
      footerHtml: [
        emailFooterLine(reason),
        emailFooterLink(unsubscribe, 'Unsubscribe'),
      ],
      postalAddress: true,
    }),
  };
}
