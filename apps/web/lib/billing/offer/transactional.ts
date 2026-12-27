/** A completed refund and a specific subscription's renewal, not checkout promises. */
export const REFUND_HEADING = 'Your refund is on its way';

export function renewalReminder(
  greeting: string,
  amount: string,
  interval: 'month' | 'year',
  when: string
) {
  return `${greeting}${greeting ? 'you' : 'You'} pay ${amount} every ${interval} for Jovie Pro. It renews on ${when} until you cancel.`;
}
