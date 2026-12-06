import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type KeyframeRecord,
  type KeyframeVerdict,
  main,
} from './golden-path-visual-review';

function record(
  overrides: Partial<KeyframeRecord['audit']> = {}
): KeyframeRecord {
  return {
    id: 'public-profile',
    sequence: 1,
    url: 'https://jov.ie/tim?mode=listen',
    file: '01-public-profile.png',
    sha256: 'a'.repeat(64),
    audit: {
      viewport: { width: 1280, height: 800 },
      overflowPx: 0,
      offscreenInteractive: [],
      smallTargets: [],
      brokenImages: [],
      ...overrides,
    },
    pageErrors: [],
  };
}

function verdict(id: string, suspected: boolean): KeyframeVerdict {
  return {
    id,
    sha256: 'b'.repeat(64),
    path: '/',
    layout: { blockers: [], warnings: [] },
    model: {
      verdict: suspected ? 'blocker' : 'pass',
      findings: suspected ? ['layout: x'] : [],
    },
    suspected,
  };
}

describe('golden path visual review --advisory (JOV-6920)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function setupDir(...records: KeyframeRecord[]) {
    const dir = mkdtempSync(join(tmpdir(), 'gpr-advisory-'));
    dirs.push(dir);
    writeFileSync(
      join(dir, 'manifest.jsonl'),
      records.map(r => JSON.stringify(r)).join('\n')
    );
    for (const r of records) writeFileSync(join(dir, r.file), 'png');
    return dir;
  }

  it('writes the same confirm schema under --advisory without exiting 1', async () => {
    const dir = setupDir(
      { ...record(), expectedArtistName: 'UNMARKED' },
      record()
    );
    const out = join(dir, 'replay.json');
    const confirm = join(dir, 'first.json');
    writeFileSync(
      confirm,
      JSON.stringify({
        keyframes: [verdict('public-profile', true), verdict('other', true)],
      })
    );
    const exitSpy = vi
      .spyOn(process, 'exit')
      .mockImplementation((() => undefined) as never);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const blockerFetch = async () =>
      Response.json({
        choices: [
          {
            message: {
              content: '{"verdict":"blocker","findings":["layout: clipped"]}',
            },
          },
        ],
      });
    await main(
      ['--dir', dir, '--out', out, '--confirm-against', confirm, '--advisory'],
      { WORKERS_AI_TOKEN: 'k' },
      blockerFetch
    );
    const written = JSON.parse(readFileSync(out, 'utf8'));
    expect(written.schema).toBe('jovie.golden-path-visual-review/v1');
    expect(written.phase).toBe('replay');
    expect(written.confirmed).toEqual(['public-profile']);
    expect(exitSpy).not.toHaveBeenCalled();
    expect(
      logSpy.mock.calls.some(
        ([line]) =>
          typeof line === 'string' &&
          line.includes(
            '::warning title=Golden path visual keyframe review (advisory)::'
          )
      )
    ).toBe(true);
  });
});
