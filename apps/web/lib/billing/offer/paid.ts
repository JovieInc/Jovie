import { PROOF_REVIEW_MS } from '@/lib/claim/artist-proof';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import type { ClaimRefundStatus } from '@/lib/stripe/claim-rejection-refund';

export const sidebarCard = {
  checking: "We're checking it's you.",
  pageConfirmed: 'Confirmed. Your page is public.',
  badgeConfirmed: 'Confirmed. Your badge is on.',
  pageFailed: "We couldn't confirm it's you.",
  refunded: 'First month refunded.',
  bioFailed: "We couldn't confirm it's you. Check your bio line.",
} as const;
const hours = PROOF_REVIEW_MS / 3_600_000;
export const paidScreen = {
  title: "You're on " + PRO_PLAN_DISPLAY_NAME + '.',
  private: "Confirm it's you, and your page goes public.",
  withEmails: 'Download your list, or get your badge next.',
  noEmails: 'Get your badge next.',
  open: 'Open Jovie',
  back: 'Back To The Steps',
  keep: 'Keep My Answer',
  steps: [
    'Copy this line.',
    'Paste it in one of these bios: Spotify, Instagram, X, TikTok, Facebook.',
    'Tell us which one.',
  ],
  otherBios: (place: string) =>
    'Your Spotify artist page has to link to your ' +
    place +
    '. Add the link in Spotify for Artists.',
  noBio: 'Can’t edit any of these bios?',
  verified: '',
  download: 'Download Your List',
  request: 'Request Badge',
  billing: 'Billing',
  submit: (place: string) => 'It’s In My ' + place + ' Bio',
  copy: { idle: 'Copy', success: 'Copied', error: 'Select Text To Copy' },
  checking: `A person checks within ${hours} hours. Keep the line up until Jovie shows you're confirmed.`,
  deadline: (place: string, time: string) =>
    'We’ll check your ' + place + ' by ' + time + '.',
  late: 'This is taking longer than we said.',
  lateDetail: 'You don’t need to do anything. Leave the line up.',
  more: 'We couldn’t find it.',
  replace: 'Replace the old code with this one, then tell us where you put it.',
  approved: 'Your page is public.',
  remove: 'You can take the line out of your bio.',
  progress: ['Paid', 'Confirm it’s you', 'Page goes public'],
  support: 'Email Support',
  see: 'See Your Page',
} as const;

export function sidebarView(
  time: string | null,
  sent: boolean,
  address: string,
  refund?: ClaimRefundStatus,
  badge = false
) {
  const due = time ? 'By ' + time : sent ? 'Taking longer' : 'In review';
  const result =
    refund === 'succeeded'
      ? sidebarCard.refunded
      : refund === 'pending'
        ? 'Your refund is on its way.'
        : 'See what you can do';
  const approved = badge
    ? sidebarCard.badgeConfirmed
    : sidebarCard.pageConfirmed;
  const [caption, ...title] = approved.split(' ');
  const { checking, pageFailed } = sidebarCard;
  const publicStep = 'Your page goes public';
  const confirm = paidScreen.progress[1];
  const more = 'We need a new line';
  return {
    proof_needed: ['One step left', confirm, publicStep, 50],
    being_checked: [due, checking, 'Leave the line up', 75],
    more_proof_needed: ['We looked', more, 'Paste it to finish', 50],
    not_confirmed: ['We looked', pageFailed, result, 0],
    approved: [caption, title.join(' '), address, 100],
  } as const;
}
