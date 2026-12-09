/**
 * Pure geometry and failure copy for the release audio waveform editor. Kept
 * beside the component so the editor file stays under the company size budget
 * and these helpers stay unit-testable without a canvas.
 */
import type { AudioPreviewFailureReason } from '@/lib/audio/decode-waveform-peaks';

export const PREVIEW_FAILURE_COPY: Record<
  AudioPreviewFailureReason,
  { readonly title: string; readonly hint: string }
> = {
  network: {
    title: 'Audio preview unavailable',
    hint: 'The file is still attached — the preview could not be loaded. Check your connection and try again.',
  },
  unavailable: {
    title: 'Audio preview unavailable',
    hint: 'The file is still attached — the preview could not be loaded.',
  },
  permission: {
    title: 'Preview not permitted',
    hint: 'Your session does not have access to this file.',
  },
  removed: {
    title: 'File no longer available',
    hint: 'The source file was removed. Upload a new file to restore the preview.',
  },
  unsupported: {
    title: 'Preview not supported',
    hint: 'This file cannot be previewed here.',
  },
};

export const WAVEFORM_WIDTH = 1000;
export const WAVEFORM_HEIGHT = 56;

export function peaksToPath(peaks: readonly number[]): string {
  const stride = WAVEFORM_WIDTH / peaks.length;
  const centerY = WAVEFORM_HEIGHT / 2;
  const amplitude = WAVEFORM_HEIGHT / 2 - 2;
  const top: string[] = [];
  const bottom: string[] = [];

  peaks.forEach((peak, index) => {
    const x = index * stride;
    const half = peak * amplitude;
    top.push(
      `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${(centerY - half).toFixed(2)}`
    );
    bottom.push(`L ${x.toFixed(2)} ${(centerY + half).toFixed(2)}`);
  });

  return `${top.join(' ')} ${[...bottom].reverse().join(' ')} Z`;
}

/** Geometry only: a playhead position, never an analytics rate. */
const PERCENT = 100;

export function percentFromMs(ms: number, durationMs: number): number {
  if (durationMs <= 0) return 0;
  return Math.max(0, Math.min(PERCENT, (ms / durationMs) * PERCENT));
}

export function msFromClientX(
  clientX: number,
  rect: DOMRect,
  durationMs: number
): number {
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return Math.round(ratio * durationMs);
}
