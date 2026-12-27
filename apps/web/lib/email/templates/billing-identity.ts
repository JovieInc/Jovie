import { BASE_URL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import {
  REFUND_HEADING,
  renewalReminder,
} from '@/lib/billing/offer/transactional';
import {
  emailButton,
  emailCode,
  emailCover,
  emailDetails,
  emailLink,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import registry from '../stream-registry.json';
import { escapeHtml } from '../utils';

export const headings = {
  failed: "Your payment didn't go through",
  ended: 'Jovie Pro has ended',
  cancelled: "You've cancelled Jovie Pro",
  subscription_refund: REFUND_HEADING,
  yearly: 'Your yearly Jovie Pro reminder',
  public: 'Your page is public',
  'public-unchecked': 'Your page is public',
  more: "One more step to confirm it's you",
  'turned-down': "We couldn't confirm it's you",
};
export type NoticePurpose = keyof typeof headings;
export type Notice =
  | { purpose: 'failed' | 'ended'; amount?: string; publicPage?: boolean }
  | { purpose: 'cancelled'; end: Date }
  | {
      purpose: 'subscription_refund';
      amount: string;
      card?: string;
      date: Date;
      charged?: Date;
      receipt?: string | null;
      ended: boolean;
    }
  | {
      purpose: 'yearly';
      amount: string;
      renewal: Date;
      interval: 'month' | 'year';
    }
  | {
      purpose: 'public' | 'public-unchecked';
      url: string;
      cover?: string | null;
    }
  | { purpose: 'more'; url: string; code: string }
  | { purpose: 'turned-down'; artist?: string | null; refunded?: string };

function date(value: Date, year = true) {
  return value.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: year ? 'numeric' : undefined,
    timeZone: 'UTC',
  });
}
function ordinal(day: number) {
  const suffix =
    day >= 11 && day <= 13
      ? 'th'
      : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] ?? 'th');
  return day + suffix;
}

export function renderNotice(data: Notice, name?: string | null) {
  const subject = headings[data.purpose];
  const html: string[] = [];
  const text = [subject];
  const hi = name ? `Hi ${name}, ` : '';
  function paragraph(line: string, small = false) {
    text.push(line);
    html.push(
      emailParagraph(
        escapeHtml(line),
        small ? { tone: 'secondary', size: 'small' } : {}
      )
    );
  }
  function button(label: string, url = BASE_URL + APP_ROUTES.SETTINGS_BILLING) {
    html.push(emailButton(url, label));
    text.push(`${label}: ${url}`);
  }
  switch (data.purpose) {
    case 'failed':
      if (data.amount)
        paragraph(
          `${hi}${hi ? 'we' : 'We'} couldn't charge your card ${data.amount} for Jovie Pro. Pro is off until it goes through.`
        );
      paragraph('Updating your card fixes it.');
      button('Update card');
      if (data.publicPage)
        paragraph('Your page stays online either way.', true);
      break;
    case 'ended':
      if (data.amount)
        paragraph(
          `${hi}${hi ? 'we' : 'We'} tried your card a few more times and couldn't take the ${data.amount}, so Pro has ended. You won't be charged.`
        );
      paragraph('Your page and link stay online, free.');
      button('Restart Pro');
      break;
    case 'cancelled':
      paragraph(
        `You keep Pro until ${date(data.end)}, and you won't be charged again.`
      );
      paragraph('After that your page stays online, free, with the same link.');
      paragraph(
        'What made you cancel? One line is plenty. Your reply goes to Tim, who started Jovie.'
      );
      break;
    case 'subscription_refund': {
      if (data.card)
        paragraph(
          `We sent ${data.amount} back to your ${data.card} on ${date(data.date, false)}. Banks usually take 5 to 10 business days to show it.`
        );
      const rows = [['Refund', data.amount]];
      if (data.charged) rows.push(['For', `Jovie Pro, ${date(data.charged)}`]);
      if (data.receipt) rows.push(['Receipt', data.receipt]);
      html.push(
        emailDetails(
          rows.map(([label, value]) => ({
            label,
            valueHtml: escapeHtml(value),
          }))
        )
      );
      for (const [label, value] of rows) text.push(`${label}: ${value}`);
      if (data.ended)
        paragraph(
          "Pro is off, and you won't be charged again. Your page stays online.",
          true
        );
      break;
    }
    case 'yearly': {
      const when =
        data.interval === 'month'
          ? `the ${ordinal(data.renewal.getUTCDate())}`
          : date(data.renewal, false);
      paragraph(renewalReminder(hi, data.amount, data.interval, when));
      button('Open Billing');
      paragraph(
        'To cancel, open Billing, then Manage Subscription. Your page stays online, free.',
        true
      );
      break;
    }
    case 'public-unchecked':
    case 'public':
      if (data.cover?.startsWith('https://'))
        html.push(emailCover(data.cover, ''));
      paragraph(
        data.purpose === 'public'
          ? `We confirmed it's you${name ? ', ' + name : ''}. Swap the code in your bio for this link, so fans can find your music and join your fan list.`
          : `${hi}${hi ? 'put' : 'Put'} this link in your Instagram bio, so fans can find your music and join your fan list.`
      );
      html.push(
        emailParagraph(
          emailLink(
            data.url,
            new URL(data.url).host + new URL(data.url).pathname
          )
        )
      );
      text.push(data.url);
      break;
    case 'more':
      paragraph(
        `${hi}${hi ? 'we' : 'We'} couldn't find the code in your bio. Here's a new one. Paste it in the same bio:`
      );
      html.push(emailCode(data.code));
      text.push(data.code);
      button("I've added it", data.url);
      paragraph(
        'Leave it there until we email you. A person checks it, usually within a day.',
        true
      );
      break;
    case 'turned-down':
      if (data.artist)
        paragraph(
          `Hi, we couldn't match you to ${data.artist}'s music, so the page stays private.`
        );
      if (data.refunded)
        paragraph(
          `We cancelled Pro and sent your ${data.refunded} back. Banks usually take 5 to 10 business days to show it.`
        );
      if (data.artist)
        paragraph(
          `Think we got it wrong? Email ${registry.streams.transactional.replyTo} from an address listed on ${data.artist}'s official pages. No address there? Reply, and we'll find another way.`
        );
      break;
  }
  if (data.purpose !== 'turned-down' && data.purpose !== 'cancelled')
    paragraph('Questions? Reply to this email.', true);
  return {
    subject,
    text: text.join('\n\n'),
    html: renderEmailLayout({
      title: subject,
      heading: subject,
      bodyHtml: html.join(''),
    }),
  };
}
