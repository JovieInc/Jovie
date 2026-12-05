import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BASELINE_SCHEMA,
  buildTable,
  checkBaseline,
  compareWithBase,
  computeGaps,
  hasClientEvent,
  parseFunnelSteps,
  parseServerEvents,
  renderMarkdown,
  SCHEMA,
  summarize,
  validateMap,
} from './golden-path-funnel.mjs';

const files = {
  'tests/a.spec.ts': "test('does the thing', () => {})",
};
const ctx = {
  outcomeActions: new Map([
    ['signup', { id: 'signup', checks: [{ file: 'x' }] }],
    ['open-gap', { id: 'open-gap', checks: [], gap: 'none yet' }],
  ]),
  frames: new Map([
    ['landing/homepage', { penNodeId: 'abc', status: 'active' }],
    ['landing/other', { penNodeId: 'pending-no-design', status: 'active' }],
  ]),
  anchors: new Set(['landing', 'checkout']),
  funnelSteps: new Set(['artist_signup/landing_view']),
  serverEvents: new Set(['checkout_initiated']),
  clientSources: ["track('plan_shown', { plan })"],
  readFile: file => files[file] ?? null,
};

const full = {
  id: 'first-touch',
  name: 'Homepage',
  surface: '/',
  anchor: 'landing',
  paidOnly: false,
  works: {
    proofs: [
      { file: 'tests/a.spec.ts', test: 'does the thing', runsOn: 'nightly' },
    ],
  },
  looksGood: {
    manifest: 'docs/pen-stills/golden-path/manifest.json',
    sectionIds: ['landing/homepage'],
  },
  conversion: { kind: 'funnel-step', name: 'artist_signup/landing_view' },
};
const bare = {
  id: 'later',
  name: 'Later',
  surface: '/later',
  anchor: 'checkout',
  paidOnly: true,
  works: null,
  looksGood: { penNodeId: 'pending-no-design' },
  conversion: null,
};
const map = steps => ({ schema: SCHEMA, steps });

describe('parsers', () => {
  it('reads funnel steps per funnel', () => {
    const source = `export const SIGNUP_FUNNEL_STEPS = {
  fan: ['a', 'b'],
  artist: [
    'x',
    // note
    'y',
  ],
} as const;`;
    assert.deepEqual(parseFunnelSteps(source), [
      'fan/a',
      'fan/b',
      'artist/x',
      'artist/y',
    ]);
  });
  it('reads server events from the inventory', () => {
    const events = parseServerEvents(
      "events: ['a_b', 'c'],\n events: [\n 'd',\n]"
    );
    assert.deepEqual([...events].sort(), ['a_b', 'c', 'd']);
  });
  it('finds client events', () => {
    assert.equal(hasClientEvent('plan_shown', ctx.clientSources), true);
    assert.equal(hasClientEvent('plan', ctx.clientSources), false);
  });
});

describe('validateMap', () => {
  it('passes a complete step and a null-marker step', () => {
    assert.deepEqual(validateMap(map([full, bare]), ctx), []);
  });
  it('fails on a broken reference', () => {
    const broken = {
      ...full,
      works: {
        proofs: [
          { file: 'tests/a.spec.ts', test: 'renamed', runsOn: 'nightly' },
        ],
      },
      looksGood: {
        manifest: 'docs/pen-stills/golden-path/manifest.json',
        sectionIds: ['landing/gone'],
      },
      anchor: 'nowhere',
      conversion: { kind: 'server-event', name: 'missing_event' },
    };
    const errors = validateMap(map([broken]), ctx).join('\n');
    assert.match(errors, /proof test "renamed"/u);
    assert.match(errors, /section landing\/gone/u);
    assert.match(errors, /anchor "nowhere"/u);
    assert.match(errors, /server event missing_event/u);
  });
  it('requires every marker key and unique ids', () => {
    const { works: _w, ...noWorks } = full;
    const errors = validateMap(
      map([noWorks, { ...full }, { ...full }]),
      ctx
    ).join('\n');
    assert.match(errors, /works must be present/u);
    assert.match(errors, /duplicate id/u);
  });
});

describe('gaps', () => {
  it('counts an outcome action only when it has a check', () => {
    const viaAction = { ...full, id: 'a', works: { action: 'signup' } };
    const viaGap = { ...full, id: 'b', works: { action: 'open-gap' } };
    assert.deepEqual(computeGaps(map([viaAction, viaGap]), ctx).works, ['b']);
  });
  it('needs an approved Pen route, not just a reference', () => {
    const unapproved = {
      ...full,
      id: 'c',
      looksGood: { capture: 'home', pen: { route: '/signup' } },
    };
    assert.deepEqual(computeGaps(map([full, unapproved]), ctx).looksGood, [
      'c',
    ]);
  });
  it('summarizes and renders the table', () => {
    const rows = buildTable(map([full, bare]), ctx);
    assert.deepEqual(summarize(rows), {
      steps: 2,
      works: 1,
      looksGood: 1,
      conversion: 1,
    });
    assert.match(renderMarkdown(rows), /\*\*2 steps\*\* \| \*\*1\/2\*\*/u);
  });
});

describe('ratchet', () => {
  const baseline = gaps => ({ schema: BASELINE_SCHEMA, gaps });
  const none = { works: [], looksGood: [], conversion: [] };
  it('passes when baseline equals the gaps', () => {
    const gaps = { ...none, works: ['later'] };
    assert.deepEqual(checkBaseline(gaps, baseline(gaps)), []);
  });
  it('fails on a new gap', () => {
    const errors = checkBaseline({ ...none, works: ['x'] }, baseline(none));
    assert.match(errors[0], /new works gap/u);
  });
  it('fails on a stale baseline entry so it can only shrink', () => {
    const errors = checkBaseline(
      none,
      baseline({ ...none, conversion: ['x'] })
    );
    assert.match(errors[0], /remove it from/u);
  });
  it('fails when the baseline grows past the merge base', () => {
    const before = baseline({ ...none, works: ['a'] });
    const after = baseline({ ...none, works: ['a', 'b'] });
    const errors = compareWithBase(map([full]), before, map([full]), after);
    assert.match(errors[0], /baseline grew/u);
  });
  it('fails a new step that ships with a gap', () => {
    const before = baseline(none);
    const after = baseline({ ...none, works: ['later'] });
    const errors = compareWithBase(
      map([full]),
      before,
      map([full, bare]),
      after
    );
    assert.match(errors.join('\n'), /new step later/u);
  });
  it('skips the base comparison on first landing', () => {
    assert.deepEqual(
      compareWithBase(null, null, map([full]), baseline(none)),
      []
    );
  });
});
