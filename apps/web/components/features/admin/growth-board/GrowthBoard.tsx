'use client';

import { Divider } from '@/components/atoms/Divider';
import { MeasuredValue } from '@/components/molecules/MeasuredValue';
import {
  TableBody,
  TableHead,
  TableRoot,
  TableRow,
} from '@/components/organisms/table/molecules/SemanticTable';

import { computeRatePercent } from '@/lib/analytics/metrics';

interface Interval {
  readonly median: number;
  readonly lower: number;
  readonly upper: number;
}

export interface GrowthBoardRow {
  readonly id: string;
  readonly name: string;
  readonly rung?: 0 | 1 | 2 | 3 | 4;
  readonly paid?: number;
  readonly loadedCac?: Interval;
  readonly paybackMonths?: Interval;
  readonly decision?: Readonly<{ label: string; date?: string }>;
}

const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
});
const months = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const columns = [
  'Loop',
  'Rung',
  'Paid',
  'Loaded CAC',
  'Payback',
  'Next decision',
];
const axisEnd = 18;
const target = 6;
const position = (value: number) =>
  `${computeRatePercent(Math.min(axisEnd, Math.max(0, value)), axisEnd, 4)}%`;

function PaybackStrip({ interval }: Readonly<{ interval: Interval }>) {
  const { median, lower, upper } = interval;
  const description = `Median ${months.format(median)} months, 80% interval ${months.format(lower)} to ${months.format(upper)} months`;

  return (
    <div className='min-w-32'>
      <div className='relative mx-1 h-5' role='img' aria-label={description}>
        <div className='absolute top-1/2 h-px w-full bg-border-subtle' />
        <div
          className='absolute inset-y-0 w-px bg-secondary-token'
          style={{ left: position(target) }}
        />
        <div
          className='absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-tertiary-token'
          style={{ left: position(lower), right: position(axisEnd - upper) }}
        />
        <div
          className='absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-token'
          style={{ left: position(median) }}
        />
      </div>
      <div
        className='relative mt-1 flex justify-between text-xs text-secondary-token'
        aria-hidden='true'
      >
        <span>0</span>
        <span
          className='absolute -translate-x-1/2'
          style={{ left: position(target) }}
        >
          6
        </span>
        <span>18 mo</span>
      </div>
      <p className='mt-1 text-xs text-secondary-token' aria-hidden='true'>
        {`${months.format(median)} mo · ${months.format(lower)} to ${months.format(upper)} mo`}
      </p>
    </div>
  );
}

function focusableScrollRegion(element: HTMLElement | null) {
  if (element) element.tabIndex = 0;
}

export function GrowthBoard({
  rows,
}: Readonly<{ rows?: readonly GrowthBoardRow[] }>) {
  const loading = rows === undefined;

  return (
    <section aria-label='Growth Board' aria-busy={loading}>
      <section
        className='overflow-x-auto'
        ref={focusableScrollRegion}
        aria-label='Growth Channels'
      >
        <TableRoot className='w-full min-w-max text-left text-app tabular-nums'>
          <TableHead>
            <TableRow className='text-xs text-secondary-token'>
              {columns.map(column => (
                <th
                  key={column}
                  scope='col'
                  className='px-3 py-2 font-medium whitespace-nowrap'
                >
                  {column}
                </th>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows?.map(row => (
              <TableRow key={row.id} className='relative align-top'>
                <th
                  scope='row'
                  className='px-3 py-3 font-medium whitespace-nowrap text-primary-token'
                >
                  <Divider
                    ariaHidden
                    className='pointer-events-none absolute inset-x-0 top-0 mask-x-from-90% mask-x-to-100%'
                  />
                  {row.name}
                </th>
                <td className='px-3 py-3'>
                  {row.rung === undefined ? (
                    <MeasuredValue state='unknown' source='Growth Ledger' />
                  ) : (
                    <span
                      className='inline-flex gap-1 align-middle'
                      role='img'
                      aria-label={`Rung ${row.rung} of 4`}
                    >
                      {[0, 1, 2, 3, 4].map(rung => (
                        <span
                          key={rung}
                          className={
                            rung <= (row.rung ?? 0)
                              ? 'size-1.5 rounded-full bg-primary-token'
                              : 'size-1.5 rounded-full bg-tertiary-token/45'
                          }
                        />
                      ))}
                    </span>
                  )}
                </td>
                <td className='px-3 py-3'>
                  {row.paid ?? (
                    <MeasuredValue state='unknown' source='Growth Ledger' />
                  )}
                </td>
                <td className='px-3 py-3'>
                  {row.loadedCac ? (
                    <>
                      <div>{currency.format(row.loadedCac.median)}</div>
                      <div className='text-xs text-secondary-token'>
                        {`${currency.format(row.loadedCac.lower)} to ${currency.format(row.loadedCac.upper)}`}
                        <span className='sr-only'> (80% interval)</span>
                      </div>
                    </>
                  ) : (
                    <MeasuredValue state='unknown' source='Growth Ledger' />
                  )}
                </td>
                <td className='px-3 py-3'>
                  {row.paybackMonths ? (
                    <PaybackStrip interval={row.paybackMonths} />
                  ) : (
                    <MeasuredValue state='unknown' source='Growth Ledger' />
                  )}
                </td>
                <td className='px-3 py-3'>
                  {row.decision?.label ?? (
                    <MeasuredValue state='unknown' source='Growth Ledger' />
                  )}
                  {row.decision?.date && (
                    <time
                      className='block text-xs text-secondary-token'
                      dateTime={row.decision.date}
                    >
                      {row.decision.date}
                    </time>
                  )}
                </td>
              </TableRow>
            ))}
            {(loading || rows?.length === 0) && (
              <TableRow>
                <td
                  colSpan={columns.length}
                  className='px-3 py-4 text-secondary-token'
                >
                  {loading
                    ? 'Loading growth channels…'
                    : 'No growth channels available.'}
                </td>
              </TableRow>
            )}
          </TableBody>
        </TableRoot>
      </section>
    </section>
  );
}
