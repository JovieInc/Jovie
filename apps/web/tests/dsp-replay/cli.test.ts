import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { parseReplayArgs, runReplayCli } from '../../scripts/eval-replay';

const webRoot = resolve(import.meta.dirname, '..', '..');
const corpusRoot = join(import.meta.dirname, '__fixtures__', 'corpus');

describe('replay CLI', () => {
  it('resolves the seed corpus and output directory by default', () => {
    const options = parseReplayArgs([], webRoot);
    expect(options.corpusDir).toBe(
      join(webRoot, 'tests/dsp-replay/__fixtures__/corpus')
    );
    expect(options.outDir).toBe(join(webRoot, '.eval/replay'));
    expect(options.checkOnly).toBe(false);
    expect(options.simulateLatency).toBe(true);
  });

  it('parses every flag', () => {
    const outDir = join(tmpdir(), 'dsp-replay-cli-parse-out');
    const baselinePath = join(tmpdir(), 'dsp-replay-cli-baseline.json');
    const options = parseReplayArgs(
      [
        '--corpus',
        corpusRoot,
        '--out',
        outDir,
        '--seed',
        's',
        '--baseline',
        baselinePath,
        '--stratum',
        'S1',
        '--limit',
        '2',
        '--cold-start-p95',
        '95',
        '--volume',
        '1000',
        '--json',
        '--gate',
        '--no-latency',
      ],
      webRoot
    );
    expect(options).toMatchObject({
      corpusDir: corpusRoot,
      outDir,
      seed: 's',
      baselinePath,
      stratum: 'S1',
      limit: 2,
      coldStartP95Ms: 95,
      volume: 1000,
      json: true,
      gate: true,
      simulateLatency: false,
    });
  });

  it('rejects an unknown option and a missing value', () => {
    expect(() => parseReplayArgs(['--nope'], webRoot)).toThrow(
      /Unknown option/
    );
    expect(() => parseReplayArgs(['--seed'], webRoot)).toThrow(/needs a value/);
  });

  it('reports a corpus check as JSON without running the resolver', async () => {
    const lines: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array): boolean => {
      lines.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    try {
      const code = await runReplayCli(
        ['--check-only', '--json', '--corpus', corpusRoot],
        webRoot
      );
      expect(code).toBe(0);
    } finally {
      process.stdout.write = write;
    }
    const summary = JSON.parse(lines.join(''));
    expect(summary.ok).toBe(true);
    expect(summary.stats.cases).toBe(12);
    expect(summary.split.train).toBe(10);
  });

  describe('a full replay', () => {
    let outDir: string;
    let written: string[];
    let code: number;

    beforeAll(async () => {
      outDir = mkdtempSync(join(tmpdir(), 'dsp-replay-cli-'));
      written = [];
      const write = process.stdout.write.bind(process.stdout);
      process.stdout.write = ((chunk: string | Uint8Array): boolean => {
        written.push(String(chunk));
        return true;
      }) as typeof process.stdout.write;
      try {
        code = await runReplayCli(
          [
            '--json',
            '--limit',
            '2',
            '--no-latency',
            '--out',
            outDir,
            '--corpus',
            corpusRoot,
          ],
          webRoot
        );
      } finally {
        process.stdout.write = write;
      }
    }, 60_000);

    afterAll(() => {
      rmSync(outDir, { recursive: true, force: true });
    });

    it('writes the manifest and both scorecards and exits clean', () => {
      expect(code).toBe(0);
      const manifest = JSON.parse(
        readFileSync(join(outDir, 'manifest.json'), 'utf8')
      );
      expect(manifest.corpus.cases).toBe(2);
      expect(manifest.deterministic_hash).toMatch(/^[a-f0-9]{64}$/);
      expect(
        JSON.parse(readFileSync(join(outDir, 'scorecard.json'), 'utf8'))
          .caseCount
      ).toBe(2);
      expect(readFileSync(join(outDir, 'scorecard.md'), 'utf8')).toContain(
        '# DSP replay scorecard'
      );
      expect(JSON.parse(written.join('')).cases).toBe(2);
    });

    it('fails the gate when a guardrail trips', async () => {
      writeFileSync(
        join(outDir, 'baseline.json'),
        JSON.stringify({ strata: {} })
      );
      const stderr: string[] = [];
      const writeStdout = process.stdout.write.bind(process.stdout);
      const writeStderr = process.stderr.write.bind(process.stderr);
      process.stdout.write = (() => true) as typeof process.stdout.write;
      process.stderr.write = ((chunk: string | Uint8Array): boolean => {
        stderr.push(String(chunk));
        return true;
      }) as typeof process.stderr.write;
      try {
        const gated = await runReplayCli(
          [
            '--json',
            '--gate',
            '--no-latency',
            '--stratum',
            'S8',
            '--out',
            outDir,
            '--corpus',
            corpusRoot,
          ],
          webRoot
        );
        expect(gated).toBe(1);
      } finally {
        process.stdout.write = writeStdout;
        process.stderr.write = writeStderr;
      }
      expect(stderr.join('')).toMatch(/Guardrails tripped: B5/);
    }, 60_000);
  });
});
