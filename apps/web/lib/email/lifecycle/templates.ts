import { cadencePhrase, claim } from '@/lib/billing/offer/claims';
import { greetingName } from '@/lib/founder-welcome/email';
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
import type { Note, Purpose } from './purposes';

export const subjects = {
  confirm: 'Paste one code to make your page public',
  checkout: 'Still want Jovie Pro?',
  share: 'Nobody has found your page yet',
  fan: 'Your first fan just joined',
  week: 'Your page got',
};

export type { Purpose };
export interface Content {
  name: string | null;
  release?: { title: string; artwork: string | null };
  code?: string | null;
  price?: string;
  visits: number;
  taps: number;
  fans: number;
  source?: string | null;
}
export function founderNote(id: Note, data: Content, line = '') {
  const hi = `Hey ${greetingName(data.name) ?? 'there'},`;
  const intro = "It's Tim White, founder of Jovie.";
  const note = (subject: string, ...lines: string[]) => ({
    subject,
    text: [hi, ...lines, 'Tim'].filter(Boolean).join('\n\n'),
  });
  switch (id) {
    case 'founder-live':
      return note(
        'your Jovie page',
        intro + ' I make music too.',
        line,
        "What made you sign up? Tell me, and I'll help you get it working."
      );
    case 'founder-code':
      return note(
        'your Jovie page is almost public',
        intro + " Your page is built. We just need to confirm it's you.",
        "Stuck on the code? Reply with your Instagram, and I'll check it with you."
      );
    case 'founder-checkout':
      return note(
        'Jovie Pro',
        intro + ' You got to the last step of Pro and stopped.',
        "What were you hoping Pro would do? I'll tell you straight if it does."
      );
    case 'founder-paid':
      return note(
        'Jovie Pro',
        intro,
        line,
        "What made you go Pro? Tell me, and I'll help you get there."
      );
  }
}

export function lifecycleEmail(
  id: keyof typeof subjects,
  data: Content,
  url: string,
  unsubscribe: string
) {
  const subject =
    id === 'week'
      ? `Your page got ${data.visits.toLocaleString('en-US')} ${data.visits === 1 ? 'visit' : 'visits'} this week`
      : subjects[id];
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
        `${hi} your page is built, and only you can see it. Paste this code in your Spotify or Instagram bio:`
      );
      add(data.code, emailCode(data.code));
      button("I've added it");
      paragraph(
        'Leave it there. A person checks it, usually within a day.',
        true
      );
      break;
    case 'checkout': {
      const cancellation = claim('billing.cancel_email');
      paragraph(
        `${hi} you got to the last step and didn't finish. ${claim('billing.checkout_unfinished')}`
      );
      if (data.price && cancellation)
        paragraph(
          `Pro is ${data.price} ${cadencePhrase('month')}. You can download the fans who shared their email with you. ${cancellation}`
        );
      button('Finish checkout');
      paragraph('Not for you? Your free page is still yours.', true);
      break;
    }
    case 'share':
      paragraph(
        `${hi} your page has been public for three days without a visitor. Put this link in your Instagram bio so fans can find it.`
      );
      add(url, emailParagraph(emailLink(url, url.replace(/^https:\/\//, ''))));
      paragraph("Already there? Reply and we'll look.", true);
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
        'Song links opened': data.taps,
        'Fans joined': data.fans,
      }).map(([label, count]) => ({
        label,
        valueHtml: count.toLocaleString('en-US'),
      }));
      add(
        rows.map(r => r.label + ': ' + r.valueHtml).join('\n'),
        emailDetails(rows)
      );
      if (data.source) paragraph(`Most visits came from ${data.source}.`);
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
