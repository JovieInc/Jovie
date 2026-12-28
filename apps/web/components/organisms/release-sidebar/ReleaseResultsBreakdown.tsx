import { PROVIDER_LABELS } from '@/lib/discography/provider-labels';
import { STREAMING_DSP_KEYS } from '@/lib/dsp-registry';
import type { ReleaseResults } from '@/types/analytics';
import type { Release } from './types';

export function ReleaseResultsBreakdown({
  report,
  release,
  showTimeZone = true,
}: {
  readonly release: Pick<Release, 'providers'>;
  readonly report: ReleaseResults;
  readonly showTimeZone?: boolean;
}) {
  const byService = new Map(report.taps.map(row => [row.provider, row.taps]));
  for (const { key } of release.providers) {
    if (STREAMING_DSP_KEYS.includes(key) && !byService.has(key))
      byService.set(key, 0);
  }
  const period =
    report.throughDay === 0
      ? 'Launch day'
      : `Launch through day ${report.throughDay}`;
  return (
    <>
      <p className='text-secondary-token'>
        {period}
        {report.complete ? '' : ' so far'}
        {showTimeZone && ` · ${report.timeZone}`}
      </p>
      {report.taps.length ? (
        <dl className='space-y-1'>
          {[...byService]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([provider, taps]) => (
              <div
                key={provider}
                className='flex items-baseline justify-between gap-2'
              >
                <dt>{PROVIDER_LABELS[provider]}</dt>
                <dd className='shrink-0 font-medium tabular-nums'>
                  {taps.toLocaleString()} {taps === 1 ? 'tap' : 'taps'}
                </dd>
              </div>
            ))}
        </dl>
      ) : null}
    </>
  );
}
