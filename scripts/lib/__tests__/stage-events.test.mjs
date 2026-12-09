import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkStageManifest } from '../../stage-manifest-check.mjs';
import { deriveStageEvents } from '../stage-derive.mjs';
import {
  buildStageSummary,
  chainStages,
  compactStageTimings,
  computeStageTimings,
  parseStageEventFeed,
  regressionFlag,
  STAGE_EVENT_SCHEMA,
  summerPickupShare,
  validateStageEvent,
  validateStageManifest,
} from '../stage-events.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const MANIFEST = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'docs/metrics/stage-manifest.json'), 'utf8')
);
const NOW = Date.parse('2026-10-20T12:00:00Z');
const iso = ms => new Date(ms).toISOString();
const ago = minutes => iso(NOW - minutes * 60_000);
const clone = value => JSON.parse(JSON.stringify(value));

const event = overrides => ({
  schema: STAGE_EVENT_SCHEMA,
  entityType: 'shipping',
  entityId: 'JovieInc/Jovie#1',
  stage: 'queued',
  enteredAt: ago(30),
  exitedAt: ago(10),
  actor: 'codex',
  outcome: 'advanced',
  sourceReceipt: 'https://github.com/JovieInc/Jovie/pull/1',
  ...overrides,
});

describe('stage manifest', () => {
  it('accepts the committed manifest and registers every delivery workflow', () => {
    expect(validateStageManifest(MANIFEST)).toEqual({ ok: true, errors: [] });
    expect(checkStageManifest({ repoRoot: REPO_ROOT })).toEqual([]);
  });

  // Law 2 / RSI win #7: live lanes-stage-feed emitters must stay pushed so
  // shipping gate/worker/outcome/repair p95 cannot silently revert to unmeasured.
  it('keeps shipping-critical lanes stages pushed (live lanes-stage-feed)', () => {
    const required = [
      ['shipping', 'worker-start'],
      ['shipping', 'gate-seat'],
      ['shipping', 'gate'],
      ['shipping', 'outcome-receipt'],
      ['remediation', 'repair-start'],
    ];
    for (const [entityType, stageId] of required) {
      const stage = MANIFEST.entities[entityType].stages.find(
        row => row.id === stageId
      );
      expect(stage, `${entityType}:${stageId}`).toMatchObject({
        status: 'pushed',
        source: 'lanes-stage-feed',
        producer: 'lanes',
      });
    }
  });

  it('rejects unregistered sources, owner-less spec stages and unordered pairs', () => {
    const broken = clone(MANIFEST);
    broken.entities.shipping.stages[0].source = 'nowhere';
    delete broken.entities['summer-turn'].stages[0].owner;
    broken.entities.release.endToEnd = [['verified', 'staging']];
    broken.producers.workflows['ci.yml'] = ['shipping:typo'];
    const { ok, errors } = validateStageManifest(broken);
    expect(ok).toBe(false);
    expect(errors).toEqual(
      expect.arrayContaining([
        'shipping.issue: source "nowhere" is not registered',
        'summer-turn.event: spec stages name an owner',
        'release: endToEnd ["verified","staging"] is not ordered',
        'producers.workflows.ci.yml: unknown stage shipping:typo',
      ])
    );
  });

  it('fails CI for a new delivery workflow that is not registered', () => {
    const root = mkdtempSync(join(tmpdir(), 'stage-manifest-'));
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    for (const file of Object.keys({
      ...MANIFEST.producers.workflows,
      ...MANIFEST.producers.exempt,
    }))
      writeFileSync(join(root, '.github/workflows', file), 'name: x\n');
    writeFileSync(join(root, '.github/workflows/web-deploy.yml'), 'name: x\n');
    writeFileSync(join(root, '.github/workflows/lint.yml'), 'name: x\n');
    expect(checkStageManifest({ repoRoot: root, manifest: MANIFEST })).toEqual([
      '.github/workflows/web-deploy.yml: delivery workflow is not registered in docs/metrics/stage-manifest.json producers (add its stages, or an exempt reason)',
    ]);
  });
});

describe('stage event contract', () => {
  it('validates fields, registered stages and time order', () => {
    expect(validateStageEvent(event({}), MANIFEST)).toEqual([]);
    expect(
      validateStageEvent(
        event({
          stage: 'shipped',
          exitedAt: ago(40),
          outcome: 'done',
          sourceReceipt: '',
        }),
        MANIFEST
      )
    ).toEqual([
      'unknown stage shipping:shipped',
      'exitedAt precedes enteredAt',
      'outcome must be one of advanced,completed,failed,abandoned,open',
      'sourceReceipt must name the evidence',
    ]);
  });

  it('parses NDJSON feeds and counts rejected rows instead of dropping them silently', () => {
    const text = [
      JSON.stringify(event({})),
      '{not json',
      JSON.stringify(event({ entityType: 'unknown' })),
      '',
    ].join('\n');
    const parsed = parseStageEventFeed(text, MANIFEST);
    expect(parsed.events).toHaveLength(1);
    expect(parsed.rejected.map(r => r.line)).toEqual([2, 3]);
  });

  it('chains observed stages, skips unobserved ones and clamps inversions', () => {
    const events = chainStages(
      'shipping',
      'JovieInc/Jovie#2',
      [
        { stage: 'merged', at: ago(10), sourceReceipt: 'r' },
        { stage: 'pr-open', at: ago(100), sourceReceipt: 'r' },
        { stage: 'queued', at: ago(5), sourceReceipt: 'r' },
        { stage: 'closed', at: ago(1), sourceReceipt: 'r' },
      ],
      MANIFEST,
      { actor: 'codex' }
    );
    expect(events.map(e => [e.stage, e.outcome])).toEqual([
      ['pr-open', 'advanced'],
      ['queued', 'advanced'],
      ['merged', 'advanced'],
      ['closed', 'completed'],
    ]);
    // queued (5m ago) → merged (10m ago) is inverted: dwell clamps to zero.
    expect(events[1].exitedAt).toBe(events[1].enteredAt);
    expect(
      events.every(e => validateStageEvent(e, MANIFEST).length === 0)
    ).toBe(true);
    const open = chainStages(
      'shipping',
      'x',
      [{ stage: 'ready', at: ago(3), sourceReceipt: 'r' }],
      MANIFEST
    );
    expect(open[0]).toMatchObject({ outcome: 'open', exitedAt: null });
    const bogus = chainStages(
      'shipping',
      'y',
      [{ stage: 'ready', at: ago(3), sourceReceipt: 'r', outcome: 'shipped' }],
      MANIFEST
    );
    expect(bogus[0].outcome).toBe('open');
  });
});

describe('stage timings', () => {
  const dwell = (stage, minutesAgo, seconds, id) =>
    event({
      stage,
      entityId: id,
      enteredAt: iso(NOW - minutesAgo * 60_000 - seconds * 1000),
      exitedAt: ago(minutesAgo),
    });

  it('computes p50/p95/n per window and arrivals for terminal stages', () => {
    const events = [
      dwell('queued', 60, 100, 'a'),
      dwell('queued', 3 * 1440, 300, 'b'),
      dwell('queued', 20 * 1440, 900, 'c'),
      dwell('gate-seat', 60, 120, 'a'),
      dwell('gate', 60, 1716, 'a'),
      event({
        stage: 'closed',
        entityId: 'a',
        enteredAt: ago(30),
        exitedAt: ago(30),
        outcome: 'completed',
      }),
    ];
    const t = computeStageTimings(events, MANIFEST, { now: NOW });
    const queued = t.entities.shipping.stages.queued;
    expect(queued['24h']).toEqual({ n: 1, p50: 100, p95: 100 });
    expect(queued['7d']).toEqual({ n: 2, p50: 100, p95: 300 });
    expect(queued['28d']).toEqual({ n: 3, p50: 300, p95: 900 });
    expect(t.entities.shipping.stages.closed).toMatchObject({
      terminal: true,
      '24h': { n: 1, p50: null, p95: null, failed: 0, failRate: 0 },
      regression: null,
    });
    expect(t.entities.shipping.stages['gate-seat']['24h']).toEqual({
      n: 1,
      p50: 120,
      p95: 120,
    });
    expect(t.entities.shipping.stages.gate['24h']).toEqual({
      n: 1,
      p50: 1716,
      p95: 1716,
    });
    expect(t.coverage).toEqual({
      stagesTotal: Object.values(MANIFEST.entities).flatMap(e => e.stages)
        .length,
      stagesWithData: 4,
      events: 6,
    });
  });

  it('times outcome receipts independently while closed remains terminal', () => {
    const events = [
      event({
        stage: 'closed',
        enteredAt: ago(60),
        exitedAt: ago(60),
        outcome: 'completed',
      }),
      ...['advanced', 'failed', 'abandoned'].map((outcome, index) => ({
        ...dwell('outcome-receipt', 10, (index + 1) * 60, `JOV-${index + 1}`),
        outcome,
      })),
    ];
    const parsed = parseStageEventFeed(
      events.map(e => JSON.stringify(e)).join('\n'),
      MANIFEST
    );
    expect(parsed.rejected).toEqual([]);
    const timings = computeStageTimings(parsed.events, MANIFEST, { now: NOW });
    const receipts = timings.entities.shipping.stages['outcome-receipt'];
    expect(receipts.terminal).toBeUndefined();
    expect(receipts['24h']).toEqual({ n: 3, p50: 120, p95: 180 });
    expect(
      compactStageTimings(timings).entities.shipping.stages['outcome-receipt'][
        '24h'
      ]
    ).toEqual([3, 120, 180]);
    expect(timings.entities.shipping.stages.closed).toMatchObject({
      terminal: true,
      '24h': { n: 1, p50: null, p95: null, failed: 0, failRate: 0 },
      regression: null,
    });
    expect(buildStageSummary(timings).slowestP95_7d).toContainEqual({
      stage: 'shipping:outcome-receipt',
      n: 3,
      p50: 120,
      p95: 180,
    });
  });

  it('reports failures and the failure rate on terminal stages', () => {
    const outcome = (id, outcome) =>
      event({
        entityType: 'summer-turn',
        stage: 'outcome',
        entityId: id,
        enteredAt: ago(30),
        exitedAt: ago(30),
        outcome,
      });
    const t = computeStageTimings(
      [
        outcome('a', 'failed'),
        outcome('b', 'failed'),
        outcome('c', 'completed'),
        outcome('d', 'failed'),
      ],
      MANIFEST,
      { now: NOW }
    );
    expect(
      compactStageTimings(t).entities['summer-turn'].stages.outcome['24h']
    ).toEqual([4, null, null, 3, 0.75]);
    expect(t.entities['summer-turn'].stages.outcome['24h']).toEqual({
      n: 4,
      p50: null,
      p95: null,
      failed: 3,
      failRate: 0.75,
    });
  });

  it('flags a p95 regression only beyond noise', () => {
    const rule = MANIFEST.regression;
    const samples = [
      ...Array.from({ length: 25 }, (_, i) => ({
        at: NOW - (10 + (i % 15)) * 86_400_000,
        value: 600,
      })),
      ...Array.from({ length: 12 }, (_, i) => ({
        at: NOW - (i % 6) * 86_400_000 - 1000,
        value: 1200,
      })),
    ];
    expect(regressionFlag(samples, NOW, rule)).toMatchObject({
      regressed: true,
      recentP95: 1200,
      baselineP95: 600,
      ratio: 2,
    });
    // Too few recent samples: no flag however bad.
    expect(regressionFlag(samples.slice(0, 30), NOW, rule).regressed).toBe(
      false
    );
    // Doubling a 20s stage is below the absolute floor.
    const tiny = samples.map(s => ({ ...s, value: s.value / 30 }));
    expect(regressionFlag(tiny, NOW, rule).regressed).toBe(false);
  });

  it('uses privacy-bound pre-aggregated timings and summarises the slowest stages', () => {
    const windows = {
      '24h': { n: 4, p50: 60, p95: 90 },
      '7d': { n: 30, p50: 80, p95: 400 },
      '28d': { n: 90, p50: 70, p95: 300 },
    };
    const t = computeStageTimings([dwell('queued', 60, 100, 'a')], MANIFEST, {
      now: NOW,
      external: {
        'revenue-funnel': {
          stages: { signup: { windows, regression: null } },
          endToEnd: {},
        },
      },
    });
    expect(t.entities['revenue-funnel'].stages.signup['7d']).toEqual(
      windows['7d']
    );
    const summary = buildStageSummary(t);
    expect(summary.slowestP95_7d.map(s => s.stage)).toEqual([
      'revenue-funnel:signup',
      'shipping:queued',
    ]);
    expect(summary.endToEnd7d['shipping:pr-open->merged']).toEqual({
      n: 0,
      p50: null,
      p95: null,
    });
  });
});

const splitSuite = (conclusion, minutes) => ({
  conclusion,
  createdAt: ago(minutes),
  updatedAt: ago(minutes),
  event: 'pull_request',
});
const redThenGreen = timeline => ({
  prs: [
    {
      repository: 'JovieInc/Jovie',
      number: 9,
      headRefName: 'feature/agent-wip',
      timeline,
      commits: [
        {
          oid: 'aaaaaaaaaaaaaaaa',
          committedDate: ago(200),
          rollup: 'FAILURE',
          suites: [splitSuite('FAILURE', 180)],
        },
        {
          oid: 'bbbb',
          committedDate: ago(160),
          rollup: 'SUCCESS',
          suites: [splitSuite('SUCCESS', 130)],
        },
      ],
    },
  ],
});
const split = (raw, type) =>
  deriveStageEvents(raw, MANIFEST)
    .filter(e => e.entityType === type)
    .map(e => [e.entityId, e.stage, e.enteredAt, e.exitedAt]);
const DWELL = [
  ['JovieInc/Jovie#9@aaaaaaaaaaaa', 'red', ago(180), ago(130)],
  ['JovieInc/Jovie#9@aaaaaaaaaaaa', 'green', ago(130), ago(130)],
];

describe('red-to-green dwell per red head, split writer vs repair', () => {
  it('counts an episode with a lane-fix label inside it as a repair', () => {
    const raw = redThenGreen([
      { type: 'labeled', at: ago(170), label: 'lane-fix-red' },
    ]);
    expect(split(raw, 'remediation-repair')).toEqual(DWELL);
    expect(split(raw, 'remediation-writer')).toEqual([]);
  });

  it('counts an episode its writer greened with no repair label as the writer', () => {
    const raw = redThenGreen([
      { type: 'labeled', at: ago(300), label: 'lane-fix-red' },
    ]);
    expect(split(raw, 'remediation-writer')).toEqual(DWELL);
    expect(split(raw, 'remediation-repair')).toEqual([]);
  });

  it('leaves a truncated timeline unsplit: it cannot prove no repair label', () => {
    const raw = redThenGreen([]);
    raw.prs[0].timelineTruncated = true;
    expect(split(raw, 'remediation-writer')).toEqual([]);
    expect(split(raw, 'remediation-repair')).toEqual([]);
  });
});

describe('summerPickupShare', () => {
  const now = Date.parse('2026-12-07T22:00:00Z');
  const pickup = (entityId, stage, exitedAt = '2026-12-06T00:00:00Z') => ({
    schema: STAGE_EVENT_SCHEMA,
    entityType: 'summer-pickup',
    entityId,
    stage,
    enteredAt: exitedAt,
    exitedAt,
    actor: 'summer-ordinary-fleet',
    outcome:
      stage === 'served'
        ? 'completed'
        : stage === 'human-gate'
          ? 'failed'
          : 'advanced',
    sourceReceipt: 'summer-company/ordinary-work/x.json',
  });

  it('divides served pickup entities by the org shipped+served count', () => {
    const events = [
      pickup('JOV-1@aaaa', 'admitted'),
      pickup('JOV-1@aaaa', 'served'),
      pickup('JOV-2@bbbb', 'admitted'),
      pickup('JOV-2@bbbb', 'served'),
      { ...event({ entityType: 'shipping' }) },
    ];
    expect(summerPickupShare(events, { shippedOrg: 20, nowMs: now })).toEqual({
      share: 0.1,
      pickedUp: 2,
      shipped: 20,
    });
  });

  it('does not count an entity whose chain carries a human-gate row', () => {
    const events = [
      pickup('JOV-1@aaaa', 'admitted'),
      pickup('JOV-1@aaaa', 'human-gate'),
      pickup('JOV-1@aaaa', 'served'),
    ];
    expect(summerPickupShare(events, { shippedOrg: 10, nowMs: now })).toEqual({
      share: 0,
      pickedUp: 0,
      shipped: 10,
    });
  });

  it('reads a window with no served pickup entities as unknown, never zero', () => {
    expect(summerPickupShare([], { shippedOrg: 20, nowMs: now })).toBeNull();
    expect(
      summerPickupShare([pickup('JOV-1@aaaa', 'admitted')], {
        shippedOrg: 20,
        nowMs: now,
      })
    ).toBeNull();
    // Stale rows fall outside the trailing 7d window.
    expect(
      summerPickupShare(
        [pickup('JOV-1@aaaa', 'served', '2026-11-01T00:00:00Z')],
        {
          shippedOrg: 20,
          nowMs: now,
        }
      )
    ).toBeNull();
  });

  it('is unknown while the org shipped+served count is unavailable', () => {
    const events = [pickup('JOV-1@aaaa', 'served')];
    expect(
      summerPickupShare(events, { shippedOrg: null, nowMs: now })
    ).toBeNull();
    expect(summerPickupShare(events, { shippedOrg: 0, nowMs: now })).toBeNull();
  });

  it('ignores non-pickup entities and keeps the 7d window bound inclusive', () => {
    const boundary = new Date(now - 7 * 86_400_000).toISOString();
    const events = [
      {
        ...event({
          entityType: 'summer-turn',
          entityId: 'a:b',
          stage: 'outcome',
        }),
      },
      pickup('JOV-1@aaaa', 'served', boundary), // exactly at the window start: in (inclusive lower bound, like the throughput windows)
      pickup(
        'JOV-2@bbbb',
        'served',
        new Date(now - 7 * 86_400_000 + 1).toISOString()
      ),
      pickup(
        'JOV-3@cccc',
        'served',
        new Date(now - 7 * 86_400_000 - 1).toISOString()
      ), // 1ms before: out
    ];
    expect(summerPickupShare(events, { shippedOrg: 4, nowMs: now })).toEqual({
      share: 0.5,
      pickedUp: 2,
      shipped: 4,
    });
  });
});
