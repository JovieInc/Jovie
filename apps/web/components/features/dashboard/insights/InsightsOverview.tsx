import { computeRatePercent } from '@/lib/analytics/metrics';
import type { DashboardAnalyticsResponse } from '@/types/analytics';
import type { InsightResponse } from '@/types/insights';

const MAX_CITIES = 5;
const MAX_SOURCES = 4;

const numberFormatter = new Intl.NumberFormat();

type Kpi = {
  readonly id: string;
  readonly label: string;
  readonly value: string;
};

/** Only real numbers become tiles; a missing metric hides its tile. */
export function buildInsightKpis(
  analytics: DashboardAnalyticsResponse | null | undefined
): Kpi[] {
  if (!analytics) return [];
  const kpis: Kpi[] = [];
  if (
    typeof analytics.unique_users === 'number' &&
    analytics.unique_users > 0
  ) {
    kpis.push({
      id: 'visitors',
      label: 'Visitors',
      value: numberFormatter.format(analytics.unique_users),
    });
  }
  if (typeof analytics.subscribers === 'number' && kpis.length > 0) {
    kpis.push({
      id: 'signups',
      label: 'Signups',
      value: numberFormatter.format(analytics.subscribers),
    });
  }
  if (typeof analytics.capture_rate === 'number' && kpis.length > 0) {
    kpis.push({
      id: 'capture-rate',
      label: 'Capture Rate',
      value: `${analytics.capture_rate.toFixed(1)}%`,
    });
  }
  return kpis;
}

/** A city is lit only when an insight actually names it. */
export function litCities(
  cities: readonly string[],
  insights: readonly InsightResponse[]
): Set<string> {
  const lit = new Set<string>();
  for (const city of cities) {
    const needle = city.trim().toLowerCase();
    if (!needle) continue;
    if (
      insights.some(i =>
        `${i.title} ${i.description}`.toLowerCase().includes(needle)
      )
    ) {
      lit.add(city);
    }
  }
  return lit;
}

export function hasInsightsOverviewData(
  analytics: DashboardAnalyticsResponse | null | undefined
): boolean {
  if (!analytics) return false;
  return (
    buildInsightKpis(analytics).length > 0 ||
    analytics.top_cities.some(r => r.city && r.count > 0) ||
    analytics.top_referrers.some(r => r.referrer && r.count > 0)
  );
}

export function InsightsOverview({
  analytics,
  insights,
}: {
  readonly analytics: DashboardAnalyticsResponse | null | undefined;
  readonly insights: readonly InsightResponse[];
}) {
  const kpis = buildInsightKpis(analytics);
  const cities = (analytics?.top_cities ?? [])
    .filter(row => row.city && row.count > 0)
    .slice(0, MAX_CITIES);
  const sources = (analytics?.top_referrers ?? [])
    .filter(row => row.referrer && row.count > 0)
    .slice(0, MAX_SOURCES);

  if (kpis.length === 0 && cities.length === 0 && sources.length === 0) {
    return null;
  }

  const maxCity = Math.max(...cities.map(c => c.count), 1);
  const lit = litCities(
    cities.map(c => c.city),
    insights
  );
  const sourceTotal = sources.reduce((sum, row) => sum + row.count, 0);

  return (
    <section
      aria-label='Audience Evidence'
      data-testid='insights-overview'
      className='space-y-4'
    >
      {kpis.length > 0 ? (
        <dl data-testid='insights-kpi-strip' className='grid grid-cols-3 gap-2'>
          {kpis.map(kpi => (
            <div
              key={kpi.id}
              className='rounded-lg border border-subtle bg-surface-0 px-3 py-2'
            >
              <dt className='text-2xs text-tertiary-token'>{kpi.label}</dt>
              <dd className='text-lg font-semibold tabular-nums text-primary-token'>
                {kpi.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {cities.length > 0 ? (
        <div data-testid='insights-top-cities'>
          <h3 className='mb-2 text-balance text-xs font-caption text-secondary-token'>
            Top Cities
          </h3>
          <ul className='space-y-1.5'>
            {cities.map(row => {
              const isLit = lit.has(row.city);
              return (
                <li
                  key={row.city}
                  className='flex items-center gap-2 text-2xs'
                  data-city-lit={isLit ? 'true' : 'false'}
                >
                  <span className='w-24 shrink-0 truncate text-secondary-token'>
                    {row.city}
                  </span>
                  <span className='h-1.5 min-w-0 flex-1 rounded-full bg-surface-1'>
                    <span
                      className='block h-full rounded-full'
                      style={{
                        width: `${Math.max(4, computeRatePercent(row.count, maxCity))}%`,
                        backgroundColor: isLit
                          ? 'var(--color-accent-blue)'
                          : 'var(--color-text-quaternary-token)',
                      }}
                    />
                  </span>
                  <span className='w-8 shrink-0 text-right tabular-nums text-tertiary-token'>
                    {numberFormatter.format(row.count)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {sources.length > 0 ? (
        <div data-testid='insights-sources'>
          <h3 className='mb-2 text-balance text-xs font-caption text-secondary-token'>
            Sources
          </h3>
          <div
            role='img'
            aria-label={sources.map(s => `${s.referrer} ${s.count}`).join(', ')}
            className='flex h-2 overflow-hidden rounded-full bg-surface-1'
          >
            {sources.map((row, index) => (
              <span
                key={row.referrer}
                className='h-full border-r border-(--color-bg-base) last:border-r-0'
                style={{
                  width: `${computeRatePercent(row.count, sourceTotal)}%`,
                  backgroundColor: 'var(--color-text-quaternary-token)',
                  opacity: 1 - index * 0.18,
                }}
              />
            ))}
          </div>
          <ul className='mt-2 flex flex-wrap gap-x-3 gap-y-1 text-2xs text-tertiary-token'>
            {sources.map(row => (
              <li key={row.referrer}>
                {row.referrer}{' '}
                <span className='tabular-nums'>
                  {Math.round(computeRatePercent(row.count, sourceTotal))}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
