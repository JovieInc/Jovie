import { DSP_REGISTRY, STREAMING_DSP_KEYS } from '@/lib/dsp-registry';

/** Live service counts for the homepage, derived entirely from the DSP registry. */
export const HOME_SPEC = {
  listen: STREAMING_DSP_KEYS.length,
  recognised: DSP_REGISTRY.length,
} as const;
