import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import type { HomeLoopRow } from '@/lib/home-loop/contract';
import type { MergedPipelineBottleneck } from '@/lib/ovie/pipeline-bottleneck';
import type { CompanyBlocker } from './company-blocker';
import type { FleetVerdict } from './fleet-verdict';
import type { OvieShipStage } from './shipping-home';
import { buildStoryFirstBottleneck } from './story-first';
import { foldStuckSources, STUCK_DRILL_DOWNS, stalledFor } from './stuck';
import evalCases from './stuck.eval.json';

type EvalCase = (typeof evalCases.cases)[number];
const NOW = Date.parse(evalCases.now);

const revenueBlocker: CompanyBlocker = {
  schema: 'jovie.company-blocker/v1',
  id: 'funnel:checkout_payment_entitlement',
  kind: 'funnel',
  step: 'checkout_payment_entitlement',
  tone: 'bad',
  text: 'Checkout is failing.',
  detailsHref: APP_ROUTES.ADMIN_GROWTH,
  since: null,
  nextAction: null,
  observedAt: evalCases.now,
};

function rowFor(item: EvalCase): HomeLoopRow<OvieShipStage>[] {
  if (!item.row) return [];
  return [
    {
      id: item.row.identifier,
      identifier: item.row.identifier,
      title: item.row.title,
      url: `https://linear.app/jovie/issue/${item.row.identifier}`,
      stage: item.row.stage as OvieShipStage,
      stageIndex: 1,
      complete: false,
      attention: null,
      updatedAt: item.row.updatedAt,
    },
  ];
}

function pipelineFor(item: EvalCase): MergedPipelineBottleneck | null {
  if (!item.pipeline) return null;
  return {
    schema: 'pipeline-bottleneck/v1',
    observedAt: item.pipeline.observedAt,
    status: item.pipeline.status as MergedPipelineBottleneck['status'],
    rank1: {
      id: 'r1',
      title: item.pipeline.oneLine,
      oneLine: item.pipeline.oneLine,
    },
    owner: null,
    dispatchRef: null,
    cost: { item: 'runners', monthlyUsd: item.pipeline.cost },
    impact: item.pipeline.impact,
    sourceDigest: 'a'.repeat(64),
    metrics: {},
  };
}

function run(item: EvalCase) {
  const rows = rowFor(item);
  const revenue = 'revenue' in item && item.revenue ? revenueBlocker : null;
  const lead = rows[0];
  const base = buildStoryFirstBottleneck({
    revenue,
    revenueRead: true,
    constraint: {
      tone: 'warn',
      text: 'Shipping off target: 1 PR failing checks',
    },
    highlight: lead
      ? { identifier: lead.identifier, title: lead.title, href: lead.url }
      : null,
    rows,
  });
  return foldStuckSources(base, {
    revenue,
    pipeline: pipelineFor(item),
    fleet: (item.fleet as FleetVerdict | null) ?? null,
    rows,
    now: NOW,
  });
}

describe('stuck eval (JOV-17731)', () => {
  it.each(evalCases.cases.map(item => [item.id, item] as const))(
    '%s',
    (_id, item) => {
      const story = run(item);
      const expected = item.expect as Record<string, unknown>;
      expect(story.eyebrow).toBe(expected.eyebrow);
      if ('title' in expected) expect(story.title).toBe(expected.title);
      if ('needs' in expected) expect(story.needs).toBe(expected.needs);
      if ('fleet' in expected) expect(story.fleet ?? null).toBe(expected.fleet);
      if ('stalledFor' in expected)
        expect(story.moving?.stalledFor ?? null).toBe(expected.stalledFor);
      expect(story.drillDowns).toEqual(STUCK_DRILL_DOWNS);
    }
  );

  it('never reports a stalled In Progress blocker as moving', () => {
    const stalled = evalCases.cases.find(
      item => item.id === 'stalled-in-progress-reported-stalled'
    );
    expect(stalled?.row?.linearStatus).toBe('In Progress');
    expect(run(stalled as EvalCase).moving?.stalledFor).toBeTruthy();
  });
});

describe('stalledFor', () => {
  it('is null below the threshold and for missing or invalid times', () => {
    expect(stalledFor(null, NOW)).toBeNull();
    expect(stalledFor('not a date', NOW)).toBeNull();
    expect(stalledFor('2026-12-20T13:00:00.000Z', NOW)).toBeNull();
  });

  it('reports hours under three days and days after', () => {
    expect(stalledFor('2026-12-19T10:00:00.000Z', NOW)).toBe('50h');
    expect(stalledFor('2026-12-16T12:00:00.000Z', NOW)).toBe('5d');
  });
});

describe('foldStuckSources', () => {
  it('leaves a loading card untouched', () => {
    const base = buildStoryFirstBottleneck({
      revenue: null,
      revenueRead: false,
      constraint: null,
      highlight: null,
    });
    expect(
      foldStuckSources(base, {
        revenue: null,
        pipeline: null,
        fleet: null,
        rows: [],
        now: NOW,
      })
    ).toBe(base);
  });

  it('shows an agentic pipeline bottleneck over an otherwise clear card', () => {
    const base = buildStoryFirstBottleneck({
      revenue: null,
      revenueRead: true,
      constraint: null,
      highlight: null,
    });
    const story = foldStuckSources(base, {
      revenue: null,
      pipeline: {
        schema: 'pipeline-bottleneck/v1',
        observedAt: '2026-12-21T11:00:00.000Z',
        status: 'agentic',
        rank1: { id: 'r', title: 'Queue', oneLine: 'Queue ejections' },
        owner: 'Fleet captain',
        dispatchRef: null,
        cost: null,
        impact: null,
        sourceDigest: 'b'.repeat(64),
        metrics: {},
      },
      fleet: null,
      rows: [],
      now: NOW,
    });
    expect(story.eyebrow).toBe('Bottleneck · Pipeline');
    expect(story.title).toBe('Queue ejections');
    expect(story.moving?.label).toBe('Fleet captain');
  });
});
