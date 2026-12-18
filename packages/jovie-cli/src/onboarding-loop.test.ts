import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { compareWindows, runLoop, steps } from './fixtures/onboarding-loop.js';

const claim = { url: 'https://onboarding.invalid/claim/demo' };
const action = (name: string, args = {}, via = 'artist') =>
  JSON.stringify({ via, name, args });

function journey(via: string) {
  const tool = (name: string, args = {}) => action(name, args, via);
  return [
    action('invite'),
    action('open', claim),
    tool('claim_handle', { handle: 'loopartist' }),
    tool('answer_onboarding_question', {
      question: 'lastGrowthAttempt',
      answer: 'Played a show and gained 20 fans',
    }),
    tool('answer_onboarding_question', {
      question: 'promoSpend',
      answer: '50_plus',
    }),
    tool('get_qualification'),
    tool('build_profile'),
    tool('publish_profile'),
    action('confirm', claim),
    tool('start_upgrade'),
    action('checkout', { url: 'https://onboarding.invalid/claim/start' }),
    action('entitlement'),
    tool('share_profile', { username: 'loopartist' }),
  ];
}

async function measure(lines: string[]) {
  async function* input() {
    yield* lines;
  }
  const now = vi.fn().mockReturnValueOnce(100).mockReturnValue(150);
  return runLoop(input(), vi.fn(), now);
}

describe('offline onboarding trial', () => {
  it('counts partial runs against 95% and flags either regression independently', async () => {
    const pass = await measure(journey('cli'));
    const fail = await measure([]);
    const baseline = Array(19).fill(pass).concat(fail);
    expect(
      compareWindows(baseline, [fail, ...baseline.slice(1)])
    ).toMatchObject({
      before: { successes: 19, targetMet: true, p50Ms: 50 },
      after: { successes: 18, targetMet: false },
      regression: true,
    });
    expect(
      compareWindows(baseline, Array(20).fill({ ...pass, activationMs: 51 }))
        .regression
    ).toBe(true);
    expect(compareWindows(baseline, Array(20).fill(pass)).regression).toBe(
      false
    );
    expect(() => compareWindows(baseline, [pass])).toThrow();
    expect(() =>
      compareWindows(baseline, Array(20).fill({ ...pass, costUsd: 1 }))
    ).toThrow();
  });
  it('tracks the golden path and distributed plugin vocabulary', () => {
    const read = (path: string) =>
      readFileSync(new URL(path, import.meta.url), 'utf8');
    const source = read(
      '../../../apps/web/lib/ovie/certifications/golden-path-status.ts'
    );
    const list = source
      .split('export const GOLDEN_PATH_STEPS = [')[1]
      ?.split(']')[0];
    expect(list?.match(/[\w-]+/g)).toEqual(steps);
    const plugin = read('../claude-plugin/skills/jovie/SKILL.md');
    for (const line of journey('mcp')) {
      const { name, via } = JSON.parse(line);
      if (via === 'mcp') expect(plugin).toContain(name);
    }
  });

  it.each(['cli', 'mcp'])(
    'round trips every %s action without live fetch',
    async via => {
      const fetch = vi.fn(() => {
        throw new Error('unexpected network');
      });
      vi.stubGlobal('fetch', fetch);
      try {
        expect(await measure(journey(via))).toMatchObject({
          completed: 10,
          total: 10,
          activationMs: 50,
          calls: 13,
          retries: 0,
          errors: 0,
          costUsd: 0,
        });
        expect(fetch).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    }
  );

  it('does not count a claim URL or checkout link as artist consent or payment', async () => {
    const lines = journey('cli');
    expect(await measure(lines.slice(0, 8))).toMatchObject({
      completed: 5,
      activationMs: null,
    });
    expect(
      await measure([...lines.slice(0, 10), action('entitlement')])
    ).toMatchObject({
      completed: 7,
      errors: 1,
      retries: 0,
      activationMs: null,
    });
  });

  it('rejects wrong inputs and counts recoveries without awarding duplicate steps', async () => {
    const lines = journey('mcp');
    lines.splice(
      2,
      0,
      action('open', claim),
      action('claim_handle', { handle: 'other' }, 'mcp')
    );
    const receipt = await measure(lines);
    expect(receipt.retries).toBe(2);
    expect(receipt).toMatchObject({
      completed: 10,
      errors: 2,
    });
  });

  it('stops untrusted input at the call limit', async () => {
    const receipt = await measure([
      ...Array(30).fill('invalid'),
      ...journey('cli'),
    ]);
    expect(receipt.retries).toBe(23);
    expect(receipt).toMatchObject({
      completed: 0,
      calls: 24,
      errors: 24,
      activationMs: null,
    });
  });
});
