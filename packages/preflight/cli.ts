import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { estimateSpeechCues, parseSubtitles } from './cues.ts';
import { defaultFixes, ffmpegArgs, planAudioFixes } from './fix.ts';
import { isTrack, renderReport, runPreflight } from './lint.ts';
import { type Cue, DESTINATIONS, type Destination } from './types.ts';

export const PREFLIGHT_USAGE = `Preflight: checks a video's words before it ships (our own lists).
  pnpm jovie preflight <subtitles.srt|.vtt> [--track caption|speech|onscreen]
  pnpm jovie preflight <cues.json>
  pnpm jovie preflight <content-project-directory>
Options:
  --destination <name>  youtube, tiktok, instagram, broadcast, brand-deal (repeatable; default youtube)
  --title <text>        video title    --description <text>  video description
  --sponsored           require a visible paid-partnership disclosure
  --fix <video> --out <file>  bleep the flagged speech with ffmpeg, then run Preflight again on the new cut
  --json                machine-readable result
Exit code: 0 pass, 2 blocked for a destination, 1 error.`;

export interface PreflightCliDeps {
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  /** Runs ffmpeg with the given argv. Injected so tests never shell out. */
  ffmpeg?: (args: string[]) => void;
}

const stripCitations = (text: string) =>
  text.replace(/\s*\[[A-Z]\d+(?:,\s*[A-Z]\d+)*\]/g, '').trim();

interface LatestProject {
  draft?: { title?: unknown; spoken?: { text?: unknown }[] };
}

/** Cues from the latest revision of a Content OS project, with spoken timing estimated. */
function projectCues(directory: string): Cue[] {
  const lines = readFileSync(join(directory, 'project.jsonl'), 'utf8')
    .split('\n')
    .filter(line => line.trim());
  const latest = JSON.parse(lines.at(-1) ?? 'null') as LatestProject | null;
  const spoken = latest?.draft?.spoken;
  if (!Array.isArray(spoken) || spoken.length === 0)
    throw new Error('That project has no spoken script yet.');
  const cues = estimateSpeechCues(
    spoken.map(block => stripCitations(String(block.text ?? '')))
  );
  const title = latest?.draft?.title;
  return typeof title === 'string' && title.trim()
    ? [{ track: 'title', text: title }, ...cues]
    : cues;
}

function jsonCues(source: string): Cue[] {
  const parsed = JSON.parse(source) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : (parsed as { cues?: unknown } | null)?.cues;
  if (!Array.isArray(list)) throw new Error('Expected a JSON array of cues.');
  return list.map((raw, i) => {
    const cue = raw as Record<string, unknown>;
    if (!isTrack(cue.track) || typeof cue.text !== 'string')
      throw new Error(`Cue ${i + 1} needs a known track and text.`);
    return {
      track: cue.track,
      text: cue.text,
      ...(typeof cue.start === 'number' ? { start: cue.start } : {}),
      ...(typeof cue.end === 'number' ? { end: cue.end } : {}),
    };
  });
}

export function loadCues(path: string, track = 'caption'): Cue[] {
  const full = resolve(path);
  if (!existsSync(full)) throw new Error(`Not found: ${path}`);
  if (statSync(full).isDirectory()) return projectCues(full);
  const source = readFileSync(full, 'utf8');
  if (extname(full).toLowerCase() === '.json') return jsonCues(source);
  if (!isTrack(track) || track === 'title' || track === 'description')
    throw new Error('--track must be caption, speech or onscreen.');
  return parseSubtitles(source, track);
}

export function runPreflightCli(
  argv: string[],
  deps: PreflightCliDeps = {}
): number {
  const out =
    deps.stdout ??
    (text => process.stdout.write(text.endsWith('\n') ? text : `${text}\n`));
  const err = deps.stderr ?? (text => process.stderr.write(`${text}\n`));
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        destination: { type: 'string', multiple: true },
        description: { type: 'string' },
        fix: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        json: { type: 'boolean' },
        out: { type: 'string' },
        sponsored: { type: 'boolean' },
        title: { type: 'string' },
        track: { type: 'string' },
      },
    });
    if (values.help || positionals.length === 0) {
      out(PREFLIGHT_USAGE);
      return values.help ? 0 : 1;
    }
    if (positionals.length !== 1)
      throw new Error(
        'Give one input: subtitles, cues JSON or a project directory.'
      );
    if (Boolean(values.fix) !== Boolean(values.out))
      throw new Error('--fix and --out go together.');
    const destinations = (values.destination ?? ['youtube']) as Destination[];
    for (const destination of destinations)
      if (!DESTINATIONS.includes(destination))
        throw new Error(
          `Unknown destination "${destination}". Use ${DESTINATIONS.join(', ')}.`
        );
    const cues: Cue[] = [
      ...(values.title
        ? [{ track: 'title' as const, text: values.title }]
        : []),
      ...(values.description
        ? [{ track: 'description' as const, text: values.description }]
        : []),
      ...loadCues(positionals[0] ?? '', values.track),
    ];
    const result = runPreflight({
      cues,
      destinations,
      ...(values.sponsored ? { sponsored: true } : {}),
    });
    out(
      values.json
        ? JSON.stringify(result, null, 2)
        : renderReport(result, destinations)
    );
    if (values.fix && values.out) {
      const plan = planAudioFixes(defaultFixes(result.findings));
      const args = ffmpegArgs(resolve(values.fix), resolve(values.out), plan);
      (deps.ffmpeg ?? defaultFfmpeg)(args);
      err(
        `Preflight: bleeped ${plan.applied.length} range(s) into ${values.out}. Run Preflight again on the new transcript before it posts.`
      );
    }
    return result.ok ? 0 : 2;
  } catch (error) {
    err(`Preflight: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

function defaultFfmpeg(args: string[]): void {
  execFileSync('ffmpeg', ['-loglevel', 'error', ...args], { stdio: 'inherit' });
}
