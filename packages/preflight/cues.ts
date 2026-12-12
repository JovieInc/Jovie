import type { Cue, Track } from './types.ts';

const STAMP =
  /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

function seconds(h: string | undefined, m: string, s: string, ms: string) {
  return (
    Number(h ?? 0) * 3600 +
    Number(m) * 60 +
    Number(s) +
    Number(ms.padEnd(3, '0')) / 1000
  );
}

/**
 * Parses SRT or WebVTT into caption cues. Strips styling tags; throws on a
 * file with no cues so an empty parse never reads as a clean pass.
 */
export function parseSubtitles(
  source: string,
  track: Track = 'caption'
): Cue[] {
  const cues: Cue[] = [];
  const blocks = source.replace(/\r/g, '').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const at = lines.findIndex(line => STAMP.test(line));
    if (at === -1) continue;
    const m = STAMP.exec(lines[at] ?? '');
    if (!m) continue;
    const text = lines
      .slice(at + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!text) continue;
    cues.push({
      track,
      start: seconds(m[1], m[2] ?? '0', m[3] ?? '0', m[4] ?? '0'),
      end: seconds(m[5], m[6] ?? '0', m[7] ?? '0', m[8] ?? '0'),
      text,
    });
  }
  if (cues.length === 0)
    throw new Error('No subtitle cues found. Expected SRT or WebVTT.');
  return cues;
}

/**
 * Turns script blocks into estimated speech cues at a reading pace, so a
 * script can be linted before it is recorded. Times are estimates; the
 * recorded transcript replaces them.
 */
export function estimateSpeechCues(
  blocks: readonly string[],
  wordsPerMinute = 150
): Cue[] {
  if (!Number.isFinite(wordsPerMinute) || wordsPerMinute <= 0)
    throw new Error('A finite positive reading pace is required.');
  let clock = 0;
  return blocks.map(text => {
    const words = text.trim().split(/\s+/u).filter(Boolean).length;
    const start = clock;
    clock += (words * 60) / wordsPerMinute;
    return {
      track: 'speech' as const,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(clock * 1000) / 1000,
      text,
    };
  });
}
