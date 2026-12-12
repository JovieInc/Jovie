import type { CompanyBurn } from '@/lib/ovie/cost-ledger/company-burn';

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});
const readingDate = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

function formatMonthly(cents: number | null) {
  return cents === null ? 'Unknown' : usd.format(cents / 100);
}

export function CompanyBurnLedger({
  ledger,
}: {
  readonly ledger: CompanyBurn | null;
}) {
  return (
    <section aria-labelledby='company-burn-heading' className='space-y-3'>
      <h2
        id='company-burn-heading'
        className='line-clamp-2 text-base font-semibold text-primary-token'
      >
        Company Burn Ledger
      </h2>
      {ledger ? (
        <>
          <dl className='grid grid-cols-2 gap-4'>
            <div>
              <dt className='text-sm text-pretty text-secondary-token'>
                Monthly cash burn
              </dt>
              <dd className='text-lg font-semibold tabular-nums'>
                {formatMonthly(ledger.cashMonthlyCents)}
              </dd>
            </div>
            <div>
              <dt className='text-sm text-pretty text-secondary-token'>
                Monthly credit usage
              </dt>
              <dd className='text-lg font-semibold tabular-nums'>
                {formatMonthly(ledger.creditMonthlyCents)}
              </dd>
            </div>
          </dl>
          {ledger.hasIncompleteReadings ? (
            <p className='text-sm text-pretty text-secondary-token'>
              Totals use the last recorded amounts. Some readings need
              verification.
            </p>
          ) : null}
          <ul className='divide-y divide-subtle border-y border-subtle'>
            {ledger.lines.map(line => (
              <li
                key={line.id}
                aria-label={line.vendor}
                className='space-y-1 py-2 text-sm'
              >
                <div className='flex flex-wrap items-baseline justify-between gap-x-3'>
                  <strong className='font-medium'>{line.vendor}</strong>
                  <span className='tabular-nums'>
                    {formatMonthly(line.monthlyCents)} · {line.funding}
                  </span>
                </div>
                <div className='flex flex-wrap gap-x-3 text-secondary-token'>
                  {line.lastReadAt && line.ageDays !== null ? (
                    <span>
                      <time dateTime={line.lastReadAt}>
                        {readingDate.format(new Date(line.lastReadAt))}
                      </time>{' '}
                      UTC ·{' '}
                      {line.ageDays === 0 ? 'Today' : `${line.ageDays}d ago`}
                    </span>
                  ) : (
                    <span>No reading recorded</span>
                  )}
                  <span className='capitalize'>{line.evidenceState}</span>
                  {line.lastChargeStatus === 'declined' ? (
                    <strong className='font-semibold text-primary-token'>
                      Payment declined
                    </strong>
                  ) : null}
                  {line.lastChargeStatus === 'retried-paid' ? (
                    <span>Paid after retry</span>
                  ) : null}
                  {line.unreadableReason ? (
                    <strong className='font-semibold text-primary-token'>
                      Source unreadable
                    </strong>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className='text-sm text-pretty text-secondary-token'>
          Awaiting company burn readings.
        </p>
      )}
    </section>
  );
}
