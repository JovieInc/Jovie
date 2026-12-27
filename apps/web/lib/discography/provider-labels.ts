import { DSP_REGISTRY } from '@/lib/dsp-registry';

/** Human-readable labels for every registry provider. */
export const PROVIDER_LABELS: Record<string, string> = Object.assign(
  Object.create(null),
  Object.fromEntries(DSP_REGISTRY.map(entry => [entry.key, entry.name]))
);
