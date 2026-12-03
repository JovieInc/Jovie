import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  dryProviders,
  FIXTURE_PASS_VERDICT,
  fixtureTransport,
  liveProviders,
} from './providers';
import { readJson, type StageAttemptRecord } from './receipts';
import { type RunFactoryOptions, runFactory } from './run';
import { editorialFoundersBrief as brief } from './test-founders-brief';

let runsDir: string;
const runDir = () => join(runsDir, 'solutions-founders');
const record = (file: string) =>
  readJson<StageAttemptRecord>(join(runDir(), file));

function run(options: Partial<RunFactoryOptions> = {}) {
  return runFactory({
    family: 'solutions',
    slug: 'founders',
    brief,
    dry: true,
    runsDir,
    allowPartial: true,
    ...options,
  });
}

beforeEach(() => {
  runsDir = mkdtempSync(join(tmpdir(), 'factory-persuasion-'));
});

afterEach(() => {
  rmSync(runsDir, { recursive: true, force: true });
});

describe('factory persuasion admission', () => {
  it('fails persuasion and stops before composition on stale research', async () => {
    const manifest = await run({
      brief: {
        ...brief,
        persuasion: { ...brief.persuasion, researchedAt: '2026-01-01' },
      },
    });

    expect(manifest).toMatchObject({
      status: 'failed',
      stoppedAt: 'persuasion',
    });
    expect(
      record('02-persuasion.attempt-3.json').receipt.invariantsFailed
    ).toContain('research-fresh');
    expect(existsSync(join(runDir(), '03-outcomes.attempt-1.json'))).toBe(
      false
    );
  });

  it('blocks live composition when research is fresh only on the brief date', async () => {
    const providers = liveProviders(null, {
      now: () => new Date('2027-01-01T00:00:00Z'),
    });

    const manifest = await run({ providers });

    expect(manifest).toMatchObject({
      status: 'failed',
      stoppedAt: 'persuasion',
    });
    expect(
      record('02-persuasion.attempt-3.json').receipt.invariantsFailed
    ).toContain('research-fresh');
  });

  it('rejects a live resume after the saved research expires', async () => {
    const providers = {
      ...dryProviders(brief),
      mode: 'live' as const,
    };
    const original = await run({ providers });
    expect(original.chain.some(link => link.stage === 'persuasion')).toBe(true);

    const resumed = await run({
      fromStage: 'copy',
      providers: { ...providers, now: () => new Date('2027-01-01T00:00:00Z') },
    });

    expect(resumed).toMatchObject({
      status: 'failed',
      stoppedAt: 'persuasion',
      reason: expect.stringContaining('research-fresh'),
    });
    expect(readJson(join(runDir(), 'run.json'))).toEqual(original);
  });

  it('reports credentials-unavailable instead of passing without models', async () => {
    const manifest = await run({
      providers: liveProviders(null, { now: dryProviders(brief).now }),
    });

    expect(manifest).toMatchObject({
      status: 'credentials-unavailable',
      stoppedAt: 'outcomes',
      mode: 'live',
    });
    const receipt = record('03-outcomes.attempt-1.json').receipt;
    expect(receipt.passed).toBe(false);
    expect(receipt.invariantsFailed).toContain('credentials-unavailable');
  });

  it('blocks publication when the final review finds an unmet persuasion job', async () => {
    let reviewed: Record<string, unknown> | undefined;
    const manifest = await run({
      providers: dryProviders(brief, {
        transport: fixtureTransport(request => {
          if (!request.prompt.includes('"requiredJobs":')) {
            return FIXTURE_PASS_VERDICT;
          }
          reviewed = JSON.parse(request.prompt);
          return JSON.stringify({
            verdict: 'fail',
            score: 0.3,
            critique: ['The page does not fulfill a required persuasion job.'],
            unsupportedClaims: [],
          });
        }),
      }),
    });

    expect(reviewed).toMatchObject({
      requiredJobs: expect.arrayContaining([
        expect.objectContaining({ routed: 'section' }),
      ]),
      market: brief.persuasion.classification,
      differentiator: brief.persuasion.differentiator,
      page: { id: 'solutions.founders' },
    });
    expect(manifest).toMatchObject({
      status: 'failed',
      stoppedAt: 'adversarial-trust',
    });
    expect(manifest.chain.some(link => link.stage === 'publish')).toBe(false);
  });

  it('with --allow-partial, live runs still stop at render without a measurer', async () => {
    const live = liveProviders(fixtureTransport(), {
      now: dryProviders(brief).now,
      generate: dryProviders(brief).generate,
    });
    const manifest = await run({ providers: live, allowPartial: true });

    expect(manifest).toMatchObject({
      status: 'credentials-unavailable',
      stoppedAt: 'render',
      mode: 'live',
    });
  });
});
