'use client';

import Link from 'next/link';
import { useCallback, useSyncExternalStore } from 'react';
import {
  HOME_SPEC_COPY,
  receiptIsFresh,
  SPEC_METRICS,
  SPEC_RECEIPT_MAX_AGE_MS,
  type SpecMetric,
  type SpecReceipts,
} from '@/data/product-truth/spec-receipts';
import generatedReceipts from '@/data/product-truth/spec-receipts.gen.json';

const metrics = Object.keys(SPEC_METRICS) as SpecMetric[];

function subscribe(receipts: SpecReceipts, onChange: () => void) {
  const now = Date.now();
  const timers = metrics.flatMap(metric => {
    const receipt = receipts[metric];
    if (!receiptIsFresh(metric, receipt, now)) return [];
    const expiresIn =
      Date.parse(receipt.measuredAt) + SPEC_RECEIPT_MAX_AGE_MS - now;
    return [window.setTimeout(onChange, expiresIn)];
  });
  document.addEventListener('visibilitychange', onChange);
  return () => {
    timers.forEach(timer => window.clearTimeout(timer));
    document.removeEventListener('visibilitychange', onChange);
  };
}

function getFreshMetrics(receipts: SpecReceipts) {
  const now = Date.now();
  return metrics
    .filter(metric => receiptIsFresh(metric, receipts[metric], now))
    .join(',');
}

// The homepage is prerendered. Validate at display time so even an old
// deployment cannot serve stale measurements in its static HTML.
export function HomepageMeasuredSpecs({
  listenServices,
  receipts = generatedReceipts,
}: Readonly<{ listenServices: number; receipts?: SpecReceipts }>) {
  const subscribeToReceipts = useCallback(
    (onChange: () => void) => subscribe(receipts, onChange),
    [receipts]
  );
  const freshMetrics = useSyncExternalStore(
    subscribeToReceipts,
    () => getFreshMetrics(receipts),
    () => ''
  );
  const visible = new Set(freshMetrics.split(','));
  return (
    <section className='hv3 py-12' aria-labelledby='home-specs-heading'>
      <div className='hv3-sheet'>
        <h2 id='home-specs-heading' className='hv3-statement text-balance'>
          {HOME_SPEC_COPY.heading}
        </h2>
        <dl className='mt-6 grid grid-cols-2 gap-6 md:grid-cols-3'>
          <div>
            <dt>{HOME_SPEC_COPY.listenServices}</dt>
            <dd>{listenServices}</dd>
          </div>
          {metrics.map(metric => {
            const receipt = receipts[metric];
            if (!receipt || !visible.has(metric)) return null;
            return (
              <div key={metric}>
                <dt>{SPEC_METRICS[metric].label}</dt>
                <dd>
                  {receipt.value}
                  {receipt.unit === '%'
                    ? '%'
                    : receipt.unit && ` ${receipt.unit}`}
                </dd>
              </div>
            );
          })}
        </dl>
        {freshMetrics && (
          <p className='mt-6 text-sm text-secondary-token'>
            {HOME_SPEC_COPY.labIntro}{' '}
            <Link
              prefetch={false}
              data-accent='ion'
              className='underline decoration-accent-blue'
              href='/tim'
            >
              {HOME_SPEC_COPY.labProfileLabel}
            </Link>
            .
          </p>
        )}
      </div>
    </section>
  );
}
