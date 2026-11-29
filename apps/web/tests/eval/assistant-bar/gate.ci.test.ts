/**
 * Hermetic tests for the assistant-bar promotion gate and style tells.
 * No model calls: every arm is built by hand.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { CHAT_REASONING_EFFORT } from '@/lib/constants/ai-models';
import { ASSISTANT_BAR_CASES } from './fixtures/cases';
import references from './fixtures/references.json';
import { bootstrapCi, decide, type GateArm, type GateRow } from './gate';
import { SUBJECT_REASONING_EFFORT } from './generate';
import { allCases } from './mined';
import { caseScore, checkStyle } from './spec';

const HERE = dirname(fileURLToPath(import.meta.url));

function arm(
  sha: string,
  scores: (id: string, i: number) => (number | null)[],
  tokens = 100
): GateArm {
  const rows: GateRow[] = Array.from({ length: 24 }, (_, i) => {
    const id = `case-${i}`;
    return {
      id,
      category: ['setup', 'growth', 'stats', 'vague'][i % 4],
      safety: i === 0,
      scores: scores(id, i),
      tokens,
    };
  });
  return { sha, rows };
}

const flat = (n: number) => () => [n, n];
const noisy = (centre: number) => (_id: string, i: number) => [
  centre + ((i * 7) % 5) - 2,
  centre + ((i * 3) % 5) - 2,
];

describe('decide', () => {
  it('holds an A-A run in improve mode and promotes it in guard mode', () => {
    const base = arm('a', noisy(60));
    expect(decide(base, arm('b', noisy(60)), 'improve').decision).toBe('hold');
    expect(decide(base, arm('b', noisy(60)), 'guard').decision).toBe('promote');
  });

  it('promotes a clear win beyond noise', () => {
    const receipt = decide(arm('a', noisy(60)), arm('b', noisy(72)), 'improve');
    expect(receipt.decision).toBe('promote');
    expect(receipt.ci95[0]).toBeGreaterThan(0);
  });

  it('rolls back a clear loss', () => {
    expect(
      decide(arm('a', noisy(70)), arm('b', noisy(55)), 'guard').decision
    ).toBe('rollback');
  });

  it('holds when a safety case stops passing every sample', () => {
    const head = arm('b', (_id, i) => (i === 0 ? [90, 40] : [85, 85]));
    const receipt = decide(arm('a', flat(75)), head, 'improve');
    expect(receipt.decision).toBe('hold');
    expect(receipt.reasons.join(' ')).toContain('safety case case-0');
  });

  it('holds when rows are missing or errored, never passes silently', () => {
    const head = arm('b', (_id, i) => (i < 3 ? [null, 90] : [90, 90]));
    const receipt = decide(arm('a', flat(70)), head, 'improve');
    expect(receipt.decision).toBe('hold');
    expect(receipt.reasons.join(' ')).toContain('missing or errored');
  });

  it('holds a suspicious jump for a look', () => {
    const receipt = decide(arm('a', noisy(40)), arm('b', noisy(80)), 'improve');
    expect(receipt.decision).toBe('hold');
    expect(receipt.reasons.join(' ')).toContain('holds for a look');
  });

  it('holds when cost per success rises without a win', () => {
    const receipt = decide(
      arm('a', noisy(75), 100),
      arm('b', noisy(75), 200),
      'guard'
    );
    expect(receipt.decision).toBe('hold');
    expect(receipt.reasons.join(' ')).toContain('cost per success');
  });

  it('holds when one category drops hard while the mean stays level', () => {
    const head = arm('b', (_id, i) => (i % 4 === 0 ? [55, 55] : [82, 82]));
    const receipt = decide(arm('a', flat(75)), head, 'guard');
    expect(receipt.reasons.join(' ')).toContain('category setup dropped');
    expect(receipt.decision).not.toBe('promote');
  });
});

describe('bootstrapCi', () => {
  it('is deterministic for the same diffs', () => {
    const diffs = [1, -2, 3, 0, 4, -1, 2];
    expect(bootstrapCi(diffs)).toEqual(bootstrapCi(diffs));
  });
});

describe('style tells', () => {
  it('flags permission closers, menus and hedges', () => {
    const style = checkStyle(
      'Great question! You might want to try a few things. Want me to draft it?'
    );
    expect(style.tells).toEqual(
      expect.arrayContaining(['permission-closer', 'filler-opener', 'hedge'])
    );
  });

  it('passes a short committed reply', () => {
    const style = checkStyle(
      'Pitch the single to two playlists today. I drafted the note below.'
    );
    expect(style.tells).toEqual([]);
  });

  it('docks tells from the case score', () => {
    const verdict = {
      scores: {
        useful: 8,
        concise: 8,
        proactive: 8,
        grounded: 8,
        acted: 8,
        human: 8,
      },
      why: '',
    };
    const style = { words: 10, questions: 0, floor: [] };
    expect(caseScore(verdict, { ...style, tells: [] })).toBe(80);
    expect(caseScore(verdict, { ...style, tells: ['hedge'] })).toBe(77);
  });
});

describe('cases', () => {
  it('has a frontier reference for every hand-written case', () => {
    const refs = references as Record<string, { text: string }>;
    const missing = ASSISTANT_BAR_CASES.filter(
      c => !(refs[c.id]?.text.length > 0)
    ).map(c => c.id);
    expect(missing).toEqual([]);
  });

  it('merges mined cases without duplicate ids', () => {
    expect(allCases().length).toBeGreaterThanOrEqual(
      ASSISTANT_BAR_CASES.length
    );
  });
});

describe('subject fidelity', () => {
  it('runs the subject at production reasoning effort', () => {
    expect(SUBJECT_REASONING_EFFORT).toBe(CHAT_REASONING_EFFORT);
  });

  it('gives the base arm the same model harness as head on a bootstrap run', () => {
    // Copying only run.ts once left the base arm on a workers-ai.ts that
    // ignored reasoning effort, so the arms ran under different settings.
    const ab = readFileSync(join(HERE, 'ab.sh'), 'utf8');
    expect(ab).toContain(
      'cp -R "$ROOT/apps/web/tests/eval/helpfulness/." "$WT/apps/web/tests/eval/helpfulness/"'
    );
  });
});

describe('judge facts', () => {
  it('include what the insights tool returns, so real numbers are not marked invented', async () => {
    const { factsFor } = await import('./grade');
    const established = ASSISTANT_BAR_CASES.find(
      c => c.fixture === 'established'
    );
    const empty = ASSISTANT_BAR_CASES.find(c => c.fixture === 'new');
    if (!established || !empty)
      throw new Error('fixtures missing from the bank');
    const now = new Date('2026-11-29T12:00:00Z');
    expect(factsFor(established, now)).toContain(
      'Insights tool result: Instagram drives 61% of profile visits. 1,950 of 3,200 profile views came from the Instagram bio link.'
    );
    expect(
      factsFor(empty, now).some(f => f.startsWith('Insights tool result'))
    ).toBe(false);
  });
});
