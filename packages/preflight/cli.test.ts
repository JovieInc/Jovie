import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runPreflightCli } from './cli.ts';

const dirs: string[] = [];
function directory(): string {
  const dir = mkdtempSync(join(tmpdir(), 'preflight-cli-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function run(argv: string[], ffmpeg?: (args: string[]) => void) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = runPreflightCli(argv, {
    stdout: text => stdout.push(text),
    stderr: text => stderr.push(text),
    ...(ffmpeg ? { ffmpeg } : {}),
  });
  return { code, stdout: stdout.join('\n'), stderr: stderr.join('\n') };
}

describe('preflight CLI', () => {
  it('passes clean subtitles and exits 0', () => {
    const dir = directory();
    const srt = join(dir, 'clean.srt');
    writeFileSync(srt, '1\n00:00:01,000 --> 00:00:02,000\nhello everyone\n');
    const result = run([srt]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Preflight: pass');
  });

  it('blocks broadcast on spoken profanity and exits 2', () => {
    const dir = directory();
    const srt = join(dir, 'talk.srt');
    writeFileSync(srt, '1\n00:00:01,000 --> 00:00:02,000\noh shit\n');
    const result = run([
      srt,
      '--track',
      'speech',
      '--destination',
      'broadcast',
    ]);
    expect(result.code).toBe(2);
    expect(result.stdout).toContain('language.profanity "s***" -> bleep');
  });

  it('reads a content project, drops citations and lints the title', () => {
    const dir = directory();
    writeFileSync(
      join(dir, 'project.jsonl'),
      `${JSON.stringify({
        draft: {
          title: 'Guaranteed streams, explained',
          spoken: [{ text: 'Labels say [C1] this is fine.' }],
        },
      })}\n`
    );
    const result = run([dir, '--json']);
    const parsed = JSON.parse(result.stdout) as {
      findings: { rule: string; track: string }[];
    };
    expect(parsed.findings).toEqual([
      expect.objectContaining({
        rule: 'copy.guaranteed-results',
        track: 'title',
      }),
    ]);
  });

  it('builds the bleep pass for --fix and hands it to ffmpeg', () => {
    const dir = directory();
    const json = join(dir, 'cues.json');
    writeFileSync(
      json,
      JSON.stringify([{ track: 'speech', text: 'fuck', start: 1, end: 2 }])
    );
    const calls: string[][] = [];
    const result = run([json, '--fix', 'in.mp4', '--out', 'out.mp4'], args =>
      calls.push(args)
    );
    expect(result.code).toBe(0);
    expect(calls[0]).toContain('-filter_complex');
    expect(result.stderr).toContain('bleeped 1 range');
  });

  it('errors on bad input instead of passing it', () => {
    expect(run([]).code).toBe(1);
    expect(run(['missing.srt']).stderr).toContain('Not found');
    expect(run(['x.srt', '--destination', 'myspace']).stderr).toContain(
      'Unknown destination'
    );
    expect(run(['x.srt', '--fix', 'a.mp4']).stderr).toContain('go together');
  });
});
