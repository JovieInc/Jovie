import type { Finding, Fix } from './types.ts';

export interface AudioFixPlan {
  /** ffmpeg -filter_complex value. */
  readonly filterComplex: string;
  /** Output label to -map. */
  readonly map: string;
  readonly applied: readonly Fix[];
}

const BLEEP_HZ = 1000;
const BLEEP_GAIN = 0.25;

const seconds = (value: number) => value.toFixed(3);

/** Merges overlapping or touching ranges so one word never gets two bleeps. */
function merge(fixes: readonly Fix[]): Fix[] {
  const sorted = [...fixes].sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  const out: Fix[] = [];
  for (const fix of sorted) {
    const last = out.at(-1);
    if (last && last.kind === fix.kind && (fix.start ?? 0) <= (last.end ?? 0)) {
      out[out.length - 1] = {
        ...last,
        end: Math.max(last.end ?? 0, fix.end ?? 0),
      };
      continue;
    }
    out.push(fix);
  }
  return out;
}

/**
 * Builds the ffmpeg audio graph for bleep and mute fixes on the speech
 * track: the speech is silenced over each range, and a tone is laid over
 * the bleeped ones. Video passes through untouched; run Preflight again on
 * the new cut before it posts.
 */
export function planAudioFixes(fixes: readonly Fix[]): AudioFixPlan {
  const timed = fixes.filter(
    fix =>
      (fix.kind === 'bleep' || fix.kind === 'mute') &&
      fix.track === 'speech' &&
      typeof fix.start === 'number' &&
      typeof fix.end === 'number' &&
      fix.end > fix.start
  );
  if (timed.length === 0)
    throw new Error('No timed bleep or mute fixes to apply.');
  const applied = [
    ...merge(timed.filter(f => f.kind === 'mute')),
    ...merge(timed.filter(f => f.kind === 'bleep')),
  ];
  const silence = applied
    .map(
      fix => `between(t,${seconds(fix.start ?? 0)},${seconds(fix.end ?? 0)})`
    )
    .join('+');
  const parts = [`[0:a]volume=enable='${silence}':volume=0[base]`];
  const bleeps = applied.filter(fix => fix.kind === 'bleep');
  bleeps.forEach((fix, i) => {
    const start = fix.start ?? 0;
    const duration = (fix.end ?? 0) - start;
    const delay = Math.round(start * 1000);
    parts.push(
      `sine=frequency=${BLEEP_HZ}:sample_rate=48000:duration=${seconds(duration)},volume=${BLEEP_GAIN},adelay=${delay}:all=1[bleep${i}]`
    );
  });
  if (bleeps.length === 0) {
    return {
      filterComplex: parts.join(';').replace('[base]', '[aout]'),
      map: '[aout]',
      applied,
    };
  }
  const inputs = ['[base]', ...bleeps.map((_, i) => `[bleep${i}]`)].join('');
  parts.push(
    `${inputs}amix=inputs=${bleeps.length + 1}:duration=first:normalize=0[aout]`
  );
  return { filterComplex: parts.join(';'), map: '[aout]', applied };
}

/** The default (first) fix of every finding, for a one-click "fix all". */
export function defaultFixes(findings: readonly Finding[]): Fix[] {
  return findings.flatMap(finding => finding.fixes.slice(0, 1));
}

/** ffmpeg argv for applying the audio plan to a file. */
export function ffmpegArgs(
  input: string,
  output: string,
  plan: AudioFixPlan
): string[] {
  return [
    '-y',
    '-i',
    input,
    '-filter_complex',
    plan.filterComplex,
    '-map',
    '0:v?',
    '-map',
    plan.map,
    '-c:v',
    'copy',
    output,
  ];
}
