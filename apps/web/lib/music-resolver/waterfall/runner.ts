export const waterfallFieldNames = [
  'platform',
  'id',
  'url',
  'kind',
  'title',
  'artist',
  'artistSlug',
  'thumbnail',
] as const;

export type WaterfallField = (typeof waterfallFieldNames)[number];

export interface FieldProvenance {
  readonly source: string;
  readonly fetchedAt: string;
  readonly confidence: number;
  readonly cached: boolean;
}

export interface ProviderHealthEntry {
  readonly provider: string;
  readonly status:
    | 'ok'
    | 'not_found'
    | 'rate_limited'
    | 'timeout'
    | 'upstream_error';
  readonly latencyMs: number;
}

export type WaterfallFields = Partial<
  Record<
    WaterfallField,
    { readonly value: string; readonly provenance: FieldProvenance }
  >
>;

export type ProviderResult =
  | { status: 'ok'; fields: WaterfallFields }
  | { status: Exclude<ProviderHealthEntry['status'], 'ok'> };

export interface WaterfallProvider {
  readonly provider: string;
  readonly costTier: number;
  readonly run: (signal: AbortSignal) => Promise<ProviderResult>;
}

export interface WaterfallResult {
  readonly fields: WaterfallFields;
  readonly providerStatus: readonly ProviderHealthEntry[];
  readonly degraded: boolean;
}

interface WaterfallOptions {
  readonly requiredFields: readonly WaterfallField[];
  readonly minConfidence?: number;
  readonly maxCostTier?: number;
  readonly providerTimeoutMs?: number;
}

async function runWithDeadline(
  provider: WaterfallProvider,
  timeoutMs: number
): Promise<ProviderResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<ProviderResult>(resolve => {
    timer = setTimeout(() => {
      resolve({ status: 'timeout' });
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([provider.run(controller.signal), deadline]);
  } catch {
    return { status: 'upstream_error' };
  } finally {
    clearTimeout(timer);
  }
}

export async function runWaterfall(
  providers: readonly WaterfallProvider[],
  {
    requiredFields,
    minConfidence = 0.9,
    maxCostTier = 0,
    providerTimeoutMs = 1500,
  }: WaterfallOptions
): Promise<WaterfallResult> {
  if (
    !Number.isFinite(minConfidence) ||
    minConfidence < 0 ||
    minConfidence > 1 ||
    !Number.isFinite(maxCostTier) ||
    maxCostTier < 0 ||
    !Number.isSafeInteger(providerTimeoutMs) ||
    providerTimeoutMs < 1 ||
    providerTimeoutMs > 30_000
  ) {
    throw new RangeError('Invalid waterfall confidence, cost, or timeout');
  }
  const fields: WaterfallFields = {};
  const providerStatus: ProviderHealthEntry[] = [];
  for (const provider of providers
    .filter(({ costTier }) => costTier >= 0 && costTier <= maxCostTier)
    .sort((a, b) => a.costTier - b.costTier)) {
    const started = performance.now();
    const result = await runWithDeadline(provider, providerTimeoutMs);
    providerStatus.push({
      provider: provider.provider,
      status: result.status,
      latencyMs: performance.now() - started,
    });
    if (result.status !== 'ok') continue;

    for (const name of waterfallFieldNames) {
      const candidate = result.fields[name];
      if (
        candidate &&
        candidate.provenance.confidence >= 0 &&
        candidate.provenance.confidence <= 1 &&
        candidate.provenance.confidence >
          (fields[name]?.provenance.confidence ?? -1)
      ) {
        fields[name] = candidate;
      }
    }
    if (
      requiredFields.length > 0 &&
      requiredFields.every(
        name => (fields[name]?.provenance.confidence ?? -1) >= minConfidence
      )
    ) {
      break;
    }
  }
  return {
    fields,
    providerStatus,
    degraded: providerStatus.some(
      ({ status }) => status !== 'ok' && status !== 'not_found'
    ),
  };
}
