import { PROOF_REVIEW_MS } from '@/lib/claim/artist-proof';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import type { ClaimRefundStatus } from '@/lib/stripe/claim-rejection-refund';

const checking = "We're checking it's you.";
const declined = "We couldn't confirm it's you.";
const hours = PROOF_REVIEW_MS / 3_600_000;
export const paidScreen = {
  title: "You're on " + PRO_PLAN_DISPLAY_NAME + '.',
  private: "Confirm it's you, and your page goes public.",
  emails: 'Download your list, or get your badge next.',
  badge: 'Get your badge next.',
  verified: '',
  open: 'Open Jovie',
  download: 'Download Your List',
  request: 'Request Badge',
  billing: 'Billing',
  first: 'Copy this line.',
  second: 'Paste it in one of these bios:',
  third: 'Tell us which one.',
  note: 'Others need a link from your Spotify page.',
  submit: (place: string) => 'It’s In My ' + place + ' Bio',
  copy: { idle: 'Copy', success: 'Copied', error: 'Select Text To Copy' },
  checking,
  review:
    'A person checks within ' +
    hours +
    " hours. Keep the line up until Jovie shows you're confirmed.",
  deadline: (place: string, time: string) =>
    'We’ll check your ' + place + ' by ' + time + '.',
  late: 'This is taking longer than we said.',
  lateDetail: 'You don’t need to do anything. Leave the line up.',
  more: 'We couldn’t find it.',
  replace: 'Replace the old code with this one, then tell us where you put it.',
  declined,
  approved: 'Your page is public.',
  remove: 'You can take the line out of your bio.',
  progress: ['Paid', 'Confirm it’s you', 'Page goes public'],
  support: 'Email Support',
  see: 'See Your Page',
} as const;

export function sidebarCard(
  time: string | null,
  sent: boolean,
  address: string,
  refund?: ClaimRefundStatus,
  badge = false
) {
  const due = time ? 'By ' + time : sent ? 'Taking longer' : 'In review';
  const result =
    refund === 'succeeded'
      ? 'First month refunded.'
      : refund === 'pending'
        ? 'Your refund is on its way.'
        : 'See what you can do';
  const approved = badge ? 'Your badge is on.' : paidScreen.approved;
  const confirm = paidScreen.progress[1];
  const publicStep = 'Your page goes public';
  const more = 'We need a new line';
  return {
    proof_needed: ['One step left', confirm, publicStep, 50],
    being_checked: [due, checking, 'Leave the line up', 75],
    more_proof_needed: ['We looked', more, 'Paste it to finish', 50],
    not_confirmed: ['We looked', declined, result, 0],
    approved: ['Confirmed.', approved, address, 100],
  } as const;
}
