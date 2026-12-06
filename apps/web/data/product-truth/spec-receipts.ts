export const SPEC_METRICS = {
  ttfbMedian: { label: 'Median time to first byte', unit: 'ms' },
  ttfbP75: { label: 'Upper-quartile time to first byte', unit: 'ms' },
  edgeRoutingMin: { label: 'Minimum edge routing time', unit: 'ms' },
  edgeRoutingMax: { label: 'Maximum edge routing time', unit: 'ms' },
  edgeCacheHitRate: { label: 'Edge cache hit rate', unit: '%' },
  htmlBrotliBytes: { label: 'Brotli HTML size', unit: 'bytes' },
  musicRecordings: { label: 'MusicRecording entries', unit: '' },
  listenActions: { label: 'ListenAction entries', unit: '' },
  desktopLcp: { label: 'Desktop largest contentful paint', unit: 'ms' },
  desktopCls: { label: 'Desktop cumulative layout shift', unit: '' },
  mobileLcp: { label: 'Mobile largest contentful paint', unit: 'ms' },
  mobileCls: { label: 'Mobile cumulative layout shift', unit: '' },
} as const;

export type SpecMetric = keyof typeof SPEC_METRICS;

export interface SpecReceipt {
  readonly value: number;
  readonly unit: string;
  readonly method: string;
  readonly sampleSize: number;
  readonly vantage: string;
  readonly measuredAt: string;
}

export type SpecReceipts = Partial<Record<SpecMetric, SpecReceipt>>;

export const SPEC_RECEIPT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export function receiptIsFresh(
  metric: SpecMetric,
  receipt: SpecReceipt | undefined,
  now: number
): receipt is SpecReceipt {
  if (!receipt) return false;
  const age = now - Date.parse(receipt.measuredAt);
  return (
    age >= 0 &&
    age < SPEC_RECEIPT_MAX_AGE_MS &&
    Number.isFinite(receipt.value) &&
    receipt.value >= 0 &&
    receipt.unit === SPEC_METRICS[metric].unit &&
    Number.isInteger(receipt.sampleSize) &&
    receipt.sampleSize > 0 &&
    Boolean(receipt.method?.trim() && receipt.vantage?.trim())
  );
}

export const HOME_SPEC_COPY = {
  heading: 'Profile Specs',
  listenServices: 'Supported streaming services',
  labIntro: 'Lab measurements from',
  labProfileLabel: 'Tim White’s live profile',
} as const;
