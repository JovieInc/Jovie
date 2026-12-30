export type JsonArray<T> = T[] | string | null;

/** Normalize array aggregates returned as decoded JSON or JSON text. */
export const parseJsonArray = <T>(value: JsonArray<T>): T[] => {
  if (!value) return [];
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T[];
    } catch {
      return [];
    }
  }

  return value;
};

export type WeeklyReleaseClickRow = {
  release_id: string;
  day: number | string;
  clicks: string | number;
};

export function mapWeeklyReleaseClicks(rows: readonly WeeklyReleaseClickRow[]) {
  const series = new Map<string, number[]>();
  for (const row of rows) {
    const day = Number(row.day);
    if (!row.release_id || day < 0 || day > 6) continue;
    const days = series.get(row.release_id) ?? new Array<number>(7).fill(0);
    days[day] = Number(row.clicks);
    series.set(row.release_id, days);
  }
  return series;
}

export type AggregateValue = string | number | null;
export type DashboardAggregateRow = {
  top_cities: JsonArray<{ city: string | null; count: number }>;
  top_countries: JsonArray<{
    country: string | null;
    count: number;
  }>;
  top_referrers: JsonArray<{
    referrer: string | null;
    count: number;
  }>;
  top_operating_systems: JsonArray<{ os: string; count: number }>;
  total_views: AggregateValue;
  unique_views: AggregateValue;
  unique_users: AggregateValue;
  total_clicks: AggregateValue;
  spotify_clicks: AggregateValue;
  social_clicks: AggregateValue;
  tip_link_visits: AggregateValue;
  recent_clicks: AggregateValue;
  listen_clicks: AggregateValue;
  subscribers: AggregateValue;
  identified_users: AggregateValue;
  top_links: JsonArray<{
    id: string | null;
    url: string | null;
    clicks: number;
  }>;
};

export function measuredCount(value: AggregateValue): number {
  const count = Number(value);
  if (
    value == null ||
    String(value).trim() === '' ||
    !Number.isSafeInteger(count) ||
    count < 0
  ) {
    throw new Error('Dashboard count unavailable');
  }
  return count;
}
