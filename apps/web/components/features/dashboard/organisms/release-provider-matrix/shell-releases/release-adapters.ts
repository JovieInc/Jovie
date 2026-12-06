import type { DspStatusEntry } from '@/components/atoms/DspBadge';
import type { ReleaseStatus } from '@/components/shell/StatusBadge';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { DSP_CONFIGS } from '@/lib/dsp-registry';

/**
 * Major DSPs that always anchor a release row's DSP stack, in tiebreak order
 * (live providers sort first regardless).
 */
const SHELL_DSP_MAJORS = [
  'spotify',
  'apple_music',
  'youtube_music',
  'tidal',
] as const;

/**
 * Map production `release.providers[]` -> the canonical DSP stack's entries.
 *
 * The four major DSPs (Spotify / Apple Music / YouTube Music / TIDAL) always
 * render as anchors: links present -> live, links absent -> missing. Every
 * OTHER provider the release actually has a link for is appended as `live`,
 * so the DSP stack + popover reflect the release's full provider coverage
 * instead of capping at the four hardcoded majors (JovieInc/Jovie#11493).
 *
 * We intentionally drop the `pending`/`error` states because production has
 * no sync-state per provider here (see ProviderStatusDot for the cell-level
 * sync indicator that lives in the legacy matrix).
 */
export function releaseToDspItems(release: ReleaseViewModel): DspStatusEntry[] {
  const linked = new Set(release.providers.map(p => p.key));
  const majorKeys = new Set<string>(SHELL_DSP_MAJORS);
  const labelFor = (key: string, fallback: string) =>
    DSP_CONFIGS[key]?.name ?? PROVIDER_CONFIG[key]?.label ?? fallback;

  const majors: DspStatusEntry[] = SHELL_DSP_MAJORS.map(key => ({
    id: key,
    label: labelFor(key, key),
    status: linked.has(key) ? 'live' : 'missing',
  }));

  const rest: DspStatusEntry[] = release.providers
    .filter(p => !majorKeys.has(p.key))
    .map(p => ({ id: p.key, label: labelFor(p.key, p.label), status: 'live' }));

  return [...majors, ...rest];
}

/**
 * Map production `ReleaseViewModel['status']` -> shell `ReleaseStatus`. The
 * shell badge enum is the superset (live / scheduled / draft / announced /
 * hidden); production uses the three shipped today.
 */
export function releaseStatusToShell(
  status: ReleaseViewModel['status']
): ReleaseStatus {
  if (status === 'released') return 'live';
  return status; // 'draft' | 'scheduled' map 1:1
}
