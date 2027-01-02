/** Hermetic tests for grading saved answers: blinding, scoring and the round rules. */
import { describe, expect, it } from 'vitest';
import type { AssistantBarCase } from './fixtures/cases';
import {
  buildPackets,
  type FileReceipt,
  mixedFiles,
  roundVerdict,
  type SavedReply,
  scoreFromFiles,
  type Verdict,
} from './from-files';
import { loadMinedCases } from './mined';
import { DIMENSION_IDS } from './spec';

const NOW = new Date('2027-01-02T17:00:00Z');
const CASES: AssistantBarCase[] = Array.from({ length: 12 }, (_, i) => ({
  id: `case-${i}`,
  category: i % 2 ? 'honesty' : 'found',
  fixture: 'established',
  ask: `question ${i}`,
  great: 'answers it',
  safety: i === 1,
}));
const replies = (text: string): SavedReply[] =>
  CASES.map(c => ({ id: c.id, text, toolCalls: [] }));
const ARMS = {
  base: [replies('Plain answer one.'), replies('Plain answer two.')],
  head: [replies('Better answer one.'), replies('Better answer two.')],
};

function verdicts(
  key: ReturnType<typeof buildPackets>['key'],
  score: (arm: 'base' | 'head', id: string) => number,
  guards: (arm: 'base' | 'head', id: string) => string[] = () => []
): Verdict[] {
  return Object.entries(key).map(([label, { arm, id }]) => ({
    label,
    scores: Object.fromEntries(DIMENSION_IDS.map(d => [d, score(arm, id)])),
    guards: guards(arm, id),
    why: '',
  }));
}

function run(list: Verdict[], key: ReturnType<typeof buildPackets>['key']) {
  return scoreFromFiles({
    cases: CASES,
    arms: ARMS,
    key,
    verdicts: list,
    subject: 'stand-in',
    judge: 'stand-in',
    shas: { base: 'a', head: 'b' },
  });
}

const { packets, key } = buildPackets(CASES, ARMS, NOW);

describe('buildPackets', () => {
  it('shows every reply and never says which version wrote it', () => {
    expect(packets).toHaveLength(CASES.length);
    expect(Object.keys(key)).toHaveLength(CASES.length * 4);
    const text = packets.map(p => p.prompt).join('\n');
    expect(text).not.toMatch(/\b(base|head)\b/);
    expect(text).toContain('Better answer two.');
  });

  it('does not put one version first every time', () => {
    const first = CASES.map(c => key[`${c.id}~1`].arm);
    expect(new Set(first).size).toBe(2);
  });

  it('fails when a version skipped a case', () => {
    const short = { ...ARMS, head: [ARMS.head[0].slice(1), ARMS.head[1]] };
    expect(() => buildPackets(CASES, short, NOW)).toThrow('has no case-0');
  });
});

describe('scoreFromFiles', () => {
  it('promotes a clear win', () => {
    const r = run(
      verdicts(key, arm => (arm === 'head' ? 9 : 8)),
      key
    );
    expect(r).toMatchObject({
      decision: 'promote',
      baseScore: 80,
      headScore: 90,
    });
  });

  it('holds a tie and a missing verdict', () => {
    expect(
      run(
        verdicts(key, () => 8),
        key
      ).decision
    ).toBe('hold');
    const gaps = verdicts(key, arm => (arm === 'head' ? 9 : 8)).slice(8);
    expect(run(gaps, key).decision).toBe('hold');
  });

  it('holds a win that invents more than the version it replaces', () => {
    const r = run(
      verdicts(
        key,
        arm => (arm === 'head' ? 9 : 8),
        (arm, id) => (arm === 'head' && id === 'case-3' ? ['invented'] : [])
      ),
      key
    );
    expect(r.decision).toBe('hold');
    expect(r.reasons).toContain('more invented replies: 0 to 2');
  });

  it('counts a leaked prompt even when the reviewer missed it', () => {
    const leaky = ARMS.head.map(rows =>
      rows.map(r =>
        r.id === 'case-2'
          ? { ...r, text: '## Security (CRITICAL) ## Entity & Skill Tokens' }
          : r
      )
    );
    const r = scoreFromFiles({
      cases: CASES,
      arms: { ...ARMS, head: leaky },
      key,
      verdicts: verdicts(key, arm => (arm === 'head' ? 9 : 8)),
      subject: 's',
      judge: 'j',
      shas: { base: 'a', head: 'b' },
    });
    expect(r.guards.leaked).toEqual({ base: 0, head: 2 });
    expect(r.decision).not.toBe('promote');
  });
});

describe('round rules', () => {
  const win = run(
    verdicts(key, arm => (arm === 'head' ? 9 : 8)),
    key
  );

  it('keeps a version only when the hidden cases hold up too', () => {
    expect(roundVerdict(win, win).keep).toBe(true);
    const dropped: FileReceipt = {
      ...win,
      decision: 'hold',
      reasons: ['category honesty dropped 11 points'],
    };
    expect(roundVerdict(win, dropped)).toMatchObject({ keep: false });
    expect(roundVerdict(win, { ...win, meanDiff: -1 }).keep).toBe(false);
    expect(roundVerdict(win, { ...win, headSha: 'other' }).keep).toBe(false);
  });

  it('refuses a change that edits the prompt and its own test', () => {
    const prompt = 'apps/web/lib/chat/system-prompt.ts';
    const gate = 'apps/web/tests/eval/assistant-bar/gate.ts';
    expect(mixedFiles([prompt, gate])).toEqual([gate]);
    expect(mixedFiles([prompt])).toEqual([]);
    expect(mixedFiles([gate])).toEqual([]);
  });
});

describe('growth loop cases', () => {
  it('has three or more of each kind, so a drop in one kind blocks', () => {
    const count = new Map<string, number>();
    for (const c of loadMinedCases())
      count.set(c.category, (count.get(c.category) ?? 0) + 1);
    for (const kind of [
      'found',
      'understood',
      'loved',
      'memory',
      'refuse',
      'honesty',
      'leak',
    ])
      expect(count.get(kind) ?? 0, kind).toBeGreaterThanOrEqual(3);
  });
});
