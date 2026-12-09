import type { ProviderDelivery } from '@/lib/ovie/cost-ledger/provider-delivery';

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});
const utc = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});
const invoiceStatus = {
  'source-confirmed': 'Finalized invoice verified against Neon.',
  stale: 'Invoice source needs a fresh read.',
  conflict: 'The invoice and payment receipt disagree.',
};

function money(cents: number | null) {
  return cents === null ? 'Unknown' : usd.format(cents / 100);
}

export function CostToDeliver({
  delivery,
}: {
  readonly delivery: ProviderDelivery | null;
}) {
  return (
    <section aria-labelledby='cost-to-deliver-heading' className='space-y-3'>
      <h2
        id='cost-to-deliver-heading'
        className='line-clamp-2 text-balance text-base font-semibold text-primary-token'
      >
        Cost To Deliver
      </h2>
      {delivery ? (
        <>
          <p className='text-sm text-pretty text-secondary-token'>
            Neon · Jovie account · {delivery.environment} scope. Invoice
            interval:{' '}
            <time dateTime={delivery.window.start}>
              {utc.format(new Date(delivery.window.start))}
            </time>{' '}
            to{' '}
            <time dateTime={delivery.window.end}>
              {utc.format(new Date(delivery.window.end))}
            </time>{' '}
            UTC (end excluded).
          </p>
          <p className='text-sm text-pretty text-secondary-token'>
            {invoiceStatus[delivery.invoiceState]} Source read:{' '}
            <time dateTime={delivery.readAt}>
              {utc.format(new Date(delivery.readAt))}
            </time>{' '}
            UTC.
          </p>
          <dl className='grid grid-cols-2 gap-4'>
            {[
              ['Invoiced', money(delivery.billedCents)],
              ['Applied credits', money(delivery.appliedCreditCents)],
              [
                'Cash paid (independently verified)',
                money(delivery.cashPaidCents),
              ],
              [
                'Eligible active workspaces',
                delivery.eligibleActiveWorkspaces ?? 'Unknown',
              ],
              [
                'Verified successful agent outcomes',
                delivery.successfulAgentOutcomes ?? 'Unknown',
              ],
              [
                'Neon invoice cost per active workspace',
                money(delivery.centsPerWorkspace),
              ],
              [
                'Neon invoice cost per successful outcome',
                money(delivery.centsPerOutcome),
              ],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className='text-sm text-pretty text-secondary-token'>
                  {label}
                </dt>
                <dd className='text-lg font-semibold tabular-nums'>{value}</dd>
              </div>
            ))}
          </dl>
          <p className='text-sm text-pretty text-secondary-token'>
            Unit costs cover Neon only. They require complete production costs
            and matching activity counts.
          </p>
        </>
      ) : (
        <p className='text-sm text-pretty text-secondary-token'>
          No verified provider invoice is available. Delivery costs are unknown.
        </p>
      )}
    </section>
  );
}
