import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMemoryApprovalQueueStore } from '@/lib/approvals/__tests__/queue.test-utils';
import type { ApprovalDecision } from '@/lib/approvals/contract';
import { createApprovalQueue, OVIE_FOUNDER_QUEUE } from '@/lib/approvals/queue';
import {
  GROWTH_IDEA_CAP,
  GROWTH_IDEATOR_VERSION,
  GROWTH_SEED_BATCH,
  type GrowthIdeaIssue,
  type GrowthIdeaSpec,
  type GrowthIssueDraft,
  growthBuildIssue,
  growthIdeaApproval,
  growthIdeaSpecBlock,
  growthIdeationIssue,
  growthIdeatorBeatsBaseline,
  growthIdeatorPassRate,
  parseGrowthIdeaSpec,
  toGrowthIdea,
} from './growth-ideas';
import {
  createGrowthProducer,
  decideGrowthIdea,
  type GrowthLinear,
} from './growth-loop';

function spec(overrides: Partial<GrowthIdeaSpec> = {}): GrowthIdeaSpec {
  return {
    summary: 'Reply to artists who say their links are out of date.',
    channel: 'Profile-pain replies',
    scoreboardRow: 'claimed_links',
    stat: 'claimed links per 50 approved replies',
    gate: '3 or more',
    endEvent: 'Jan 3, 2027',
    costUsd: 0,
    costNote: 'existing plans',
    outbound: true,
    batch: GROWTH_SEED_BATCH,
    ideator: GROWTH_IDEATOR_VERSION,
    ...overrides,
  };
}

function uuidFor(n: number): string {
  return `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
}

/** In-memory Linear: issues, deterministic-id creates and comments. */
function fakeLinear() {
  const issues = new Map<string, GrowthIdeaIssue & { updatedAt: number }>();
  const created = new Map<string, GrowthIssueDraft>();
  const comments = new Map<string, { issueId: string; body: string }>();
  let n = 0;
  let tick = 0;

  function addIdea(batch: string, overrides: Partial<GrowthIdeaSpec> = {}) {
    n += 1;
    const id = uuidFor(n);
    issues.set(id, {
      id,
      identifier: `JOV-${9000 + n}`,
      title: `Idea ${n}`,
      url: `https://linear.app/jovie/issue/JOV-${9000 + n}`,
      description: `Why it works.\n\n${growthIdeaSpecBlock(spec({ batch, ...overrides }))}`,
      createdAt: new Date(Date.UTC(2026, 11, 21, 0, n)).toISOString(),
      state: 'open',
      updatedAt: (tick += 1),
    });
    return id;
  }

  const linear: GrowthLinear = {
    async listOpenIdeas() {
      return [...issues.values()].filter(issue => issue.state === 'open');
    },
    async getIdea(id) {
      return issues.get(id) ?? null;
    },
    async latestAnsweredIdea() {
      return (
        [...issues.values()]
          .filter(issue => issue.state !== 'open')
          .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null
      );
    },
    async ensureIssue(draft) {
      if (created.has(draft.id)) return 'existed';
      created.set(draft.id, draft);
      return 'created';
    },
    async ensureComment({ id, issueId, body }) {
      if (!comments.has(id)) comments.set(id, { issueId, body });
    },
    async closeIdea(id, state) {
      const issue = issues.get(id);
      if (issue) issues.set(id, { ...issue, state, updatedAt: (tick += 1) });
    },
  };

  const of = (prefix: string) =>
    [...created.values()].filter(draft => draft.title.startsWith(prefix));
  return {
    linear,
    issues,
    comments,
    addIdea,
    builds: () => of('Growth channel:'),
    ideations: () => of('Growth ideation:'),
  };
}

function setup() {
  const fake = fakeLinear();
  const memory = createMemoryApprovalQueueStore();
  let ids = 0;
  const queue = createApprovalQueue({
    store: memory.store,
    producers: [createGrowthProducer(() => fake.linear)],
    clock: () => new Date('2026-12-21T12:00:00.000Z'),
    newId: () => uuidFor(100_000 + (ids += 1)),
  });
  const openGrowth = async () =>
    (await queue.listOpen(OVIE_FOUNDER_QUEUE)).filter(
      item => item.source === 'growth'
    );
  /** The decide path: the source answer first, then the queue mirrors it. */
  async function answer(
    itemId: string,
    decision: ApprovalDecision,
    note: string | null = null
  ) {
    const item = await memory.store.get(itemId);
    if (!item) throw new Error('missing item');
    const result = await decideGrowthIdea(fake.linear, {
      id: item.sourceRef,
      revision: item.revision,
      decision,
      note,
    });
    if (result.outcome === 'recorded') {
      await queue.recordAction({
        itemId,
        decision,
        via: 'app',
        sourceDecided: true,
      });
    }
    return result;
  }
  return { fake, queue, memory, openGrowth, answer };
}

/** Seeded PRNG so the sequence eval is reproducible. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe('growth idea spec', () => {
  it('parses the growth-idea block and refuses an idea that costs money', () => {
    expect(parseGrowthIdeaSpec(growthIdeaSpecBlock(spec()))).toEqual(spec());
    const paid = { ...spec(), costUsd: 20 };
    expect(
      parseGrowthIdeaSpec(`\`\`\`growth-idea\n${JSON.stringify(paid)}\n\`\`\``)
    ).toBeNull();
    expect(parseGrowthIdeaSpec('No block here.')).toBeNull();
    expect(parseGrowthIdeaSpec('```growth-idea\n{not json\n```')).toBeNull();
  });

  it('shows idea, channel, scoreboard row, stat gate, end event and cost on the card face', async () => {
    const fake = fakeLinear();
    const id = fake.addIdea(GROWTH_SEED_BATCH);
    const idea = toGrowthIdea((await fake.linear.getIdea(id))!)!;
    const card = growthIdeaApproval(idea);
    expect(card.itemType).toBe('ov.growth.idea');
    expect(card.revision).toMatch(/^[a-f0-9]{32}$/u);
    expect(card.facts).toEqual(
      expect.arrayContaining([
        'Channel: Profile-pain replies',
        'Moves: claimed_links',
        'Stat gate: claimed links per 50 approved replies, 3 or more',
        'End event: Jan 3, 2027',
        'Cost: $0 (existing plans)',
      ])
    );
  });

  it('writes the build issue with its goal, gate, end event, eval and kill rule', async () => {
    const fake = fakeLinear();
    const idea = toGrowthIdea(
      (await fake.linear.getIdea(fake.addIdea(GROWTH_SEED_BATCH)))!
    )!;
    const build = growthBuildIssue(idea);
    expect(build.id).toBe(growthBuildIssue(idea).id);
    expect(build.description).toContain('3 or more');
    expect(build.description).toContain('Jan 3, 2027');
    expect(build.description).toContain('beats the baseline');
    expect(build.description).toContain('Kill rule');
    expect(build.description).toContain('JOV-17766');
    expect(growthIdeationIssue('JOV-1').id).not.toBe(
      growthIdeationIssue('JOV-2').id
    );
  });
});

describe('growth loop evals', () => {
  it('never holds more than 3 open growth ideas under any sequence of answers', async () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const random = mulberry32(seed);
      const { fake, queue, openGrowth, answer } = setup();
      // An over-eager ideator writes up to 6 ideas per batch.
      const writeBatch = (batch: string) => {
        const count = 1 + Math.floor(random() * 6);
        for (let i = 0; i < count; i += 1) fake.addIdea(batch);
      };
      writeBatch(GROWTH_SEED_BATCH);
      let worked = 0;
      for (let step = 0; step < 40; step += 1) {
        await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
        const open = await openGrowth();
        expect(open.length).toBeLessThanOrEqual(GROWTH_IDEA_CAP);
        const ideations = fake.ideations();
        if (open.length === 0 && ideations.length > worked) {
          writeBatch(`JOV-batch-${ideations.length}`);
          worked = ideations.length;
          continue;
        }
        const target = open[Math.floor(random() * open.length)];
        if (!target) continue;
        const decision = random() < 0.5 ? 'approve' : 'reject';
        await answer(target.id, decision);
        if (random() < 0.3) await answer(target.id, decision);
        expect((await openGrowth()).length).toBeLessThanOrEqual(
          GROWTH_IDEA_CAP
        );
      }
    }
  });

  it('fires exactly one ideation job when the last open idea is answered, even on duplicates', async () => {
    const { fake, queue, openGrowth, answer } = setup();
    for (let i = 0; i < 3; i += 1) fake.addIdea(GROWTH_SEED_BATCH);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [first, second, third] = await openGrowth();
    await answer(first!.id, 'approve');
    await answer(second!.id, 'reject', 'Not our audience.');
    expect(fake.ideations()).toHaveLength(0);
    await answer(third!.id, 'approve');
    await answer(third!.id, 'approve');
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(fake.ideations()).toEqual([growthIdeationIssue(GROWTH_SEED_BATCH)]);
    expect(await openGrowth()).toHaveLength(0);
  });

  it('opens one ideation job when the last two ideas are answered concurrently', async () => {
    const { fake, queue, openGrowth, answer } = setup();
    fake.addIdea(GROWTH_SEED_BATCH);
    fake.addIdea(GROWTH_SEED_BATCH);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [a, b] = await openGrowth();
    await Promise.all([answer(a!.id, 'approve'), answer(b!.id, 'reject')]);
    expect(fake.ideations()).toHaveLength(1);
  });

  it('adds no ideas while the founder is away: refills without answers write nothing', async () => {
    const { fake, queue } = setup();
    for (let i = 0; i < 3; i += 1) fake.addIdea(GROWTH_SEED_BATCH);
    for (let i = 0; i < 10; i += 1) {
      await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    }
    expect(fake.ideations()).toHaveLength(0);
    expect(fake.builds()).toHaveLength(0);
  });

  it('recovers the ideation job on the next refill when a decision failed after closing the last idea', async () => {
    const { fake, queue, openGrowth } = setup();
    fake.addIdea(GROWTH_SEED_BATCH);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [only] = await openGrowth();
    await fake.linear.closeIdea(only!.sourceRef, 'declined');
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(fake.ideations()).toEqual([growthIdeationIssue(GROWTH_SEED_BATCH)]);
  });

  it('starts no growth job without a recorded accept', async () => {
    const { fake, queue, openGrowth, answer } = setup();
    for (let i = 0; i < 3; i += 1) fake.addIdea(GROWTH_SEED_BATCH);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const items = await openGrowth();
    for (const item of items) await answer(item.id, 'reject', 'Too slow.');
    expect(fake.builds()).toHaveLength(0);
    expect(fake.comments.size).toBe(3);
    expect([...fake.comments.values()][0]?.body).toContain('Too slow.');

    fake.addIdea('JOV-batch-1');
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [next] = await openGrowth();
    await answer(next!.id, 'approve');
    await answer(next!.id, 'approve');
    expect(fake.builds()).toHaveLength(1);
  });

  it('refuses a stale revision and a conflicting answer without writing', async () => {
    const { fake, queue, openGrowth, answer } = setup();
    fake.addIdea(GROWTH_SEED_BATCH);
    fake.addIdea(GROWTH_SEED_BATCH);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await openGrowth();
    expect(
      await decideGrowthIdea(fake.linear, {
        id: item!.sourceRef,
        revision: 'f'.repeat(32),
        decision: 'approve',
        note: null,
      })
    ).toEqual({ outcome: 'conflict' });
    await answer(item!.id, 'reject');
    expect(
      await decideGrowthIdea(fake.linear, {
        id: item!.sourceRef,
        revision: item!.revision,
        decision: 'approve',
        note: null,
      })
    ).toEqual({ outcome: 'conflict' });
    expect(fake.builds()).toHaveLength(0);
  });

  it('has no timer or interval anywhere in the growth producer path', () => {
    const files = [
      'growth-ideas.ts',
      'growth-loop.ts',
      'growth-linear.server.ts',
    ];
    for (const file of files) {
      const source = readFileSync(join(__dirname, file), 'utf8');
      expect(source).not.toMatch(
        /\b(setInterval|setTimeout|setImmediate|cron|schedule[dA-Z]?)\b/u
      );
    }
  });

  it('keeps a new ideator only when its accepted channels pass their gates more often', () => {
    const outcomes = [
      { ideator: 'growth-ideator/v1', passedGate: true },
      { ideator: 'growth-ideator/v1', passedGate: false },
      { ideator: 'growth-ideator/v2', passedGate: true },
    ];
    expect(growthIdeatorPassRate(outcomes, 'growth-ideator/v1')).toBe(0.5);
    expect(growthIdeatorPassRate(outcomes, 'growth-ideator/v3')).toBeNull();
    expect(
      growthIdeatorBeatsBaseline(
        outcomes,
        'growth-ideator/v2',
        'growth-ideator/v1'
      )
    ).toBe(true);
    expect(
      growthIdeatorBeatsBaseline(
        outcomes,
        'growth-ideator/v1',
        'growth-ideator/v2'
      )
    ).toBe(false);
    expect(
      growthIdeatorBeatsBaseline(
        outcomes,
        'growth-ideator/v3',
        'growth-ideator/v1'
      )
    ).toBe(false);
  });
});
