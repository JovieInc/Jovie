import { getDspDisplayName } from '@/lib/dsp-registry';
import type { PreviewSource } from './types';

/**
 * Labels for preview sources that are not DSP registry keys. Registry
 * providers take their product name from `getDspDisplayName` so a new DSP
 * does not need another hardcoded map.
 */
const NON_DSP_PREVIEW_LABELS = {
  musicfetch: 'MusicFetch preview',
  audio_url: 'Stored audio',
} as const satisfies Partial<Record<Exclude<PreviewSource, null>, string>>;

export function previewSourceLabel(
  source: PreviewSource | null | undefined
): string | null {
  if (!source) return null;
  if (source === 'musicfetch' || source === 'audio_url') {
    return NON_DSP_PREVIEW_LABELS[source];
  }
  const name = getDspDisplayName(source);
  return name ? `${name} preview` : null;
}
