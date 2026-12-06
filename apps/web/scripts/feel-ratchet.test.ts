import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FeelWindowSnapshot } from '../tests/feel/feel-probe';
import type { FeelScenario } from '../tests/feel/feel-scenarios';
import {
  droppedFrames,
  evaluate,
  type FeelBaseline,
  type FeelMetrics,
  groupReceipts,
  judge,
  metricsFromSnapshot,
  nextBaseline,
  readReceipts,
  renderSummary,
} from './feel-ratchet';

const BUDGET: FeelScenario['budget'] = {
  p95LatencyMs: 50,
  firstLatencyMs: 100,
  shift: 0.01,
  flickers: 0,
  droppedFrames: 2,
  maxBlockingMs: 50,
};

const SMOOTH: FeelMetrics = {
  interactionCount: 40,
  p95LatencyMs: 24,
  firstLatencyMs: 32,
  shift: 0,
  maxJumpPx: 0,
  flickers: 0,
  droppedFrames: 0,
  maxBlockingMs: 0,
};

function scenario(
  id: string,
  extra: Partial<Pick<FeelScenario, 'expectsInput'>> = {}
): FeelScenario {
  return {
    id,
    label: id,
    route: '/',
    auth: false,
    platforms: ['desktop'],
    watch: [],
    budget: BUDGET,
    owners: [],
    ready: async () => {},
    run: async () => {},
    ...extra,
  };
}

function snapshot(
  overrides: Partial<FeelWindowSnapshot> = {}
): FeelWindowSnapshot {
  return {
    label: 'composer.desktop',
    durationMs: 2000,
    eventTimingSupported: true,
    loafSupported: true,
    interactions: [],
    layoutShifts: [],
    longFrames: [],
    frameGapsMs: [],
    geometry: [],
    ...overrides,
  };
}

function interaction(latencyMs: number, interactionId: number) {
  return {
    interactionId,
    name: 'keydown',
    startMs: interactionId * 40,
    latencyMs,
    inputDelayMs: 1,
    processingMs: 1,
    presentationMs: latencyMs - 2,
    target: 'textarea',
  };
}

const outcomes = (findings: ReturnType<typeof judge>) =>
  Object.fromEntries(findings.map(item => [item.metric, item.outcome]));

describe('droppedFrames', () => {
  it('counts frames missed beyond the cadence', () => {
    expect(droppedFrames([])).toBe(0);
    expect(droppedFrames([16, 17, 16, 16])).toBe(0);
    // A 100 ms gap at a 16 ms cadence hides five frames.
    expect(droppedFrames([16, 16, 100, 16, 16])).toBe(5);
  });
});

describe('metricsFromSnapshot', () => {
  it('counts shifts after input, the largest jump and blocking', () => {
    const metrics = metricsFromSnapshot(
      snapshot({
        interactions: [
          interaction(80, 1),
          interaction(24, 2),
          interaction(16, 3),
        ],
        layoutShifts: [
          { startMs: 10, value: 0.012, hadRecentInput: true, sources: [] },
          { startMs: 20, value: 0.004, hadRecentInput: false, sources: [] },
        ],
        geometry: [
          {
            selector: '[data-testid="chat-composer-surface"]',
            kind: 'move',
            atMs: 12,
            deltaPx: 34,
          },
          {
            selector: '[data-testid="chat-composer-surface"]',
            kind: 'flicker',
            atMs: 30,
            deltaPx: 0,
          },
        ],
        longFrames: [
          { startMs: 0, durationMs: 120, blockingMs: 70, scripts: [] },
        ],
      })
    );
    expect(metrics).toEqual({
      interactionCount: 3,
      p95LatencyMs: 80,
      firstLatencyMs: 80,
      shift: 0.016,
      maxJumpPx: 34,
      flickers: 1,
      droppedFrames: 0,
      maxBlockingMs: 70,
    });
  });
});

describe('judge', () => {
  it('passes a smooth flow', () => {
    const findings = judge(
      'composer.desktop',
      scenario('composer'),
      SMOOTH,
      undefined
    );
    expect(findings.every(item => item.outcome === 'pass')).toBe(true);
  });

  it('blocks a planted first-keystroke jump with no baseline', () => {
    const findings = judge(
      'composer.desktop',
      scenario('composer'),
      { ...SMOOTH, maxJumpPx: 34 },
      undefined
    );
    expect(outcomes(findings).maxJumpPx).toBe('regression');
  });

  it('lists known jank as debt, and blocks it getting worse', () => {
    const baseline = { ...SMOOTH, maxJumpPx: 34, p95LatencyMs: 72 };
    const same = judge(
      'c.desktop',
      scenario('c'),
      { ...SMOOTH, maxJumpPx: 35, p95LatencyMs: 80 },
      baseline
    );
    expect(outcomes(same)).toMatchObject({
      maxJumpPx: 'debt',
      p95LatencyMs: 'debt',
    });
    const worse = judge(
      'c.desktop',
      scenario('c'),
      { ...SMOOTH, maxJumpPx: 40, p95LatencyMs: 120 },
      baseline
    );
    expect(outcomes(worse)).toMatchObject({
      maxJumpPx: 'regression',
      p95LatencyMs: 'regression',
    });
  });

  it('never lets a new flicker through', () => {
    const findings = judge(
      'c.desktop',
      scenario('c'),
      { ...SMOOTH, flickers: 1 },
      SMOOTH
    );
    expect(outcomes(findings).flickers).toBe('regression');
  });

  it('fails a run that timed no interactions unless the flow has no input', () => {
    const empty = { ...SMOOTH, interactionCount: 0 };
    expect(
      outcomes(judge('c.desktop', scenario('c'), empty, SMOOTH)).coverage
    ).toBe('regression');
    expect(
      outcomes(
        judge('c.desktop', scenario('c'), empty, SMOOTH, {
          expectsInput: false,
        })
      ).coverage
    ).toBeUndefined();
  });
});

describe('evaluate and nextBaseline', () => {
  it('honours expectsInput per scenario', () => {
    const measured = new Map([
      ['scroll.desktop', { ...SMOOTH, interactionCount: 0 }],
      ['type.desktop', { ...SMOOTH, interactionCount: 0 }],
    ]);
    const findings = evaluate(measured, undefined, [
      scenario('scroll', { expectsInput: false }),
      scenario('type'),
    ]);
    const coverage = findings.filter(item => item.metric === 'coverage');
    expect(coverage.map(item => item.key)).toEqual(['type.desktop']);
  });

  it('only ever lowers existing entries and adds new ones', () => {
    const previous: FeelBaseline = {
      schema: 'jovie.feel-baseline/v1',
      measuredOn: 'runner',
      entries: { 'c.desktop': { ...SMOOTH, maxJumpPx: 34, p95LatencyMs: 40 } },
    };
    const next = nextBaseline(
      previous,
      new Map([
        ['c.desktop', { ...SMOOTH, maxJumpPx: 50, p95LatencyMs: 30 }],
        ['d.desktop', SMOOTH],
      ]),
      'other'
    );
    expect(next.entries['c.desktop']).toMatchObject({
      maxJumpPx: 34,
      p95LatencyMs: 30,
    });
    expect(next.entries['d.desktop']).toEqual(SMOOTH);
    expect(next.measuredOn).toBe('runner');
  });

  it('summarises regressions first and debt after', () => {
    const summary = renderSummary(
      judge(
        'c.desktop',
        scenario('c'),
        { ...SMOOTH, maxJumpPx: 34, flickers: 1 },
        { ...SMOOTH, maxJumpPx: 34 }
      )
    );
    expect(summary).toContain('1 new jank regression');
    expect(summary).toContain('Known debt');
  });
});

describe('readReceipts', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('takes the median of fresh loads per scenario and platform', () => {
    dir = mkdtempSync(join(tmpdir(), 'feel-'));
    mkdirSync(join(dir, 'frames'));
    const jumps = [34, 2, 38];
    jumps.forEach((deltaPx, runIndex) => {
      writeFileSync(
        join(dir as string, `c.desktop.run${runIndex}.json`),
        JSON.stringify({
          schema: 'jovie.feel-receipt/v1',
          scenarioId: 'c',
          platform: 'desktop',
          runIndex,
          snapshot: snapshot({
            interactions: [interaction(20, 1)],
            geometry: [{ selector: 'x', kind: 'move', atMs: 1, deltaPx }],
          }),
        })
      );
    });
    writeFileSync(join(dir, 'frames', 'ignored.json'), '{}');
    const grouped = groupReceipts(readReceipts(dir));
    expect([...grouped.keys()]).toEqual(['c.desktop']);
    expect(grouped.get('c.desktop')?.maxJumpPx).toBe(34);
  });
});

describe('scenariosForChangedFiles', () => {
  it('runs every scenario when the gate itself changes and none for unrelated files', async () => {
    const { FEEL_SCENARIOS, scenariosForChangedFiles } = await import(
      '../tests/feel/feel-scenarios'
    );
    expect(
      scenariosForChangedFiles(['apps/web/scripts/feel-ratchet.ts'])
    ).toHaveLength(FEEL_SCENARIOS.length);
    expect(
      scenariosForChangedFiles(['apps/web/playwright.config.feel.ts'])
    ).toHaveLength(FEEL_SCENARIOS.length);
    expect(scenariosForChangedFiles(['docs/README.md'])).toEqual([]);
    const composer = scenariosForChangedFiles([
      'apps/web/components/jovie/components/ChatInput.tsx',
    ]).map(item => item.id);
    expect(composer).toContain('chat-composer-typing');
  });
});
