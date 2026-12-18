// Tests for skill routing evals and the live ablation runner.
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildPrompt,
  evaluateSkill,
  grade,
  pickModel,
  planRuns,
  proxyLabel,
  RECEIPT_SCHEMA,
  runRelay,
  runUrl,
} from './live.mjs';
import { recordCase, recordFromReceipt } from './record.mjs';
import { buildRanker, loadCases, runRouting, tokens } from './route.mjs';
import { shouldRun } from './schedule.mjs';

const CATALOG = [
  { name: 'copywriting', description: 'Write or rewrite landing page copy.' },
  { name: 'perf', description: 'Measure and fix slow bundle size and tests.' },
  { name: 'investors', description: 'Load investor records into Airtable.' },
];

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'skill-evals-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function skill(name) {
  return `---\nname: ${name}\ndescription: Use when testing ${name}.\n---\nBody\n`;
}

test('tokens drop stopwords and fold simple plurals', () => {
  assert.deepEqual(tokens('Rewrite the landing pages'), [
    'rewrite',
    'land',
    'page',
  ]);
});

test('the ranker puts the matching description first', () => {
  const rank = buildRanker(CATALOG);
  assert.equal(rank('rewrite the landing page copy')[0], 'copywriting');
  assert.equal(rank('the bundle size is slow')[0], 'perf');
});

test('runRouting reports should and shouldNot misses', () => {
  const cases = [
    {
      file: 'c/copywriting.json',
      skill: 'copywriting',
      routing: {
        should: [{ prompt: 'rewrite landing copy', source: 'golden' }],
        shouldNot: [{ prompt: 'landing page copy rewrite', source: 'real' }],
      },
    },
    { file: 'c/ghost.json', skill: 'ghost', routing: {} },
  ];
  const { results, misses } = runRouting({ catalog: CATALOG, cases, k: 1 });
  assert.deepEqual(results, [{ skill: 'copywriting', passed: 1, total: 2 }]);
  assert.equal(misses.length, 2);
  assert.match(misses[0], /should not win/);
  assert.match(misses[1], /no catalog skill named ghost/);
});

test('loadCases rejects a case without a source', () => {
  const root = fixture({
    'scripts/skill-evals/cases/a.json': JSON.stringify({
      schema: 'jovie-skill-eval/v1',
      skill: 'a',
      routing: { should: [{ prompt: 'x' }] },
    }),
  });
  assert.throws(() => loadCases({ root }), /needs a prompt and a source/);
  rmSync(root, { recursive: true, force: true });
});

test('grade applies each rule and leaves skillInvoked to the routing eval', () => {
  const run = { text: 'A clear headline' };
  const expect = [
    { skillInvoked: true },
    { includes: 'headline' },
    { excludes: 'unlock' },
    { regex: '^a clear' },
  ];
  assert.equal(grade(run, expect).pass, true);
  const off = grade({ text: 'x' }, [{ skillInvoked: true }]);
  assert.equal(off.pass, false, 'a run with nothing checked does not pass');
  assert.throws(() => grade(run, [{ nope: 1 }]), /unknown expectation/);
});

test('buildPrompt adds the skill only to the with run', () => {
  assert.doesNotMatch(buildPrompt({ task: 'go', skillText: '' }), /<skill>/);
  const withSkill = buildPrompt({ task: 'go', skillText: 'Body' });
  assert.match(withSkill, /<skill>\nBody\n<\/skill>/);
  assert.match(withSkill, /Task:\ngo$/);
});

test('pickModel takes the route model, or another the route lists', () => {
  const route = { model: 'm1', models: ['m1', 'm2'] };
  assert.equal(pickModel({}, route), 'm1');
  assert.equal(pickModel({ SKILL_EVAL_MODEL: 'm2' }, route), 'm2');
  assert.throws(
    () => pickModel({ SKILL_EVAL_MODEL: 'other' }, route),
    /not a dev\.evals model/
  );
});

test('proxyLabel marks every non-Claude model as a proxy', () => {
  assert.equal(proxyLabel('vendor/glm-test'), 'GLM proxy, not a Claude result');
  assert.match(proxyLabel('vendor/deepseek-test'), /^DeepSeek proxy/);
  assert.match(proxyLabel('other-model'), /^other-model proxy/);
  assert.equal(proxyLabel('vendor/claude-test'), null);
});

test('runRelay reads the JSON answer and its cost', async () => {
  const seen = [];
  const call = async options => {
    seen.push(options);
    return { text: '{"answer":"ok"}', usage: { neurons: 1000 } };
  };
  const out = await runRelay({ prompt: 'p', model: 'm', call });
  assert.equal(out.text, 'ok');
  assert.equal(out.costUsd, 0.011);
  assert.equal(seen[0].model, 'm');
  assert.equal(seen[0].content, 'p');
  const raw = await runRelay({
    prompt: 'p',
    model: 'm',
    call: async () => ({ text: 'plain', usage: {} }),
  });
  assert.equal(raw.text, 'plain');
  await assert.rejects(
    runRelay({
      prompt: 'p',
      model: 'm',
      call: async () => {
        throw new Error('relay 500');
      },
    }),
    /relay 500/
  );
});

test('evaluateSkill compares runs with and without the skill', async () => {
  const root = fixture({
    '.claude/skills/a/SKILL.md': skill('a'),
    'scripts/skill-evals/cases/a.json': JSON.stringify({
      schema: 'jovie-skill-eval/v1',
      skill: 'a',
      routing: {},
      tasks: [{ id: 't', prompt: 'go', expect: [{ includes: 'ok' }] }],
    }),
  });
  const run = async ({ prompt }) => ({
    text: prompt.includes('<skill>') ? 'ok' : 'meh',
    costUsd: 0.5,
  });
  try {
    const receipt = await evaluateSkill({ root, skill: 'a', model: 'm', run });
    assert.deepEqual(receipt.summary, {
      with: 1,
      without: 0,
      lift: 1,
      noiseBand: 0.25,
    });
    assert.deepEqual(
      receipt.results.map(row => row.attempt),
      [1, 2, 3]
    );
    assert.equal(receipt.repeats, 3);
    assert.equal(receipt.verdict, 'earns-its-place');
    assert.equal(receipt.status, 'executed');
    assert.ok(Number.isFinite(Date.parse(receipt.ranAt)));
    assert.equal(receipt.route, 'dev.evals');
    assert.equal(receipt.costUsd, 3);
    assert.equal(receipt.proxy, 'm proxy, not a Claude result');
    const flat = await evaluateSkill({
      root,
      skill: 'a',
      model: 'm',
      run: async () => ({ text: 'ok' }),
    });
    assert.equal(flat.verdict, 'inconclusive');
    let withCalls = 0;
    const imperfect = await evaluateSkill({
      root,
      skill: 'a',
      model: 'm',
      run: async ({ prompt }) => ({
        text: prompt.includes('<skill>') && ++withCalls <= 2 ? 'ok' : 'miss',
      }),
    });
    assert.equal(imperfect.summary.with, 2 / 3);
    assert.equal(imperfect.verdict, 'earns-its-place');
    const broken = await evaluateSkill({
      root,
      skill: 'a',
      model: 'm',
      run: async ({ prompt }) => {
        if (prompt.includes('<skill>')) throw new Error('truncated');
        return { text: 'ok' };
      },
    });
    assert.equal(broken.verdict, 'error');
    assert.deepEqual(
      broken.errors,
      [1, 2, 3].map(i => `t attempt ${i} with: truncated`)
    );
    assert.equal(broken.results[0].without.pass, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('planRuns counts both arms and repeats against the cap', () => {
  const task = { id: 't', prompt: 'go', expect: [{ includes: 'ok' }] };
  const root = fixture({
    'scripts/skill-evals/cases/a.json': JSON.stringify({
      schema: 'jovie-skill-eval/v1',
      skill: 'a',
      routing: {},
      tasks: [task, { ...task, id: 'u' }],
    }),
    'scripts/skill-evals/cases/b.json': JSON.stringify({
      schema: 'jovie-skill-eval/v1',
      skill: 'b',
      routing: {},
    }),
  });
  try {
    assert.deepEqual(planRuns({ root, maxRuns: 4, repeats: 1 }), {
      skills: ['a'],
      runs: 4,
    });
    assert.throws(() => planRuns({ root, maxRuns: 11 }), /12 runs planned/);
    assert.equal(planRuns({ root, skill: 'a' }).runs, 12);
    assert.throws(() => planRuns({ root, maxRuns: 25 }), /at most 24/);
    assert.throws(() => planRuns({ root, repeats: 0 }), /--repeats/);
    assert.throws(() => planRuns({ root, maxRuns: Number.NaN }), /positive/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('recordCase adds a failure case once and refuses secrets', () => {
  const root = fixture({});
  const base = { root, skill: 'a', ref: 'JOV-1', today: '2026-11-29' };
  assert.equal(recordCase({ ...base, kind: 'should', prompt: 'do a' }), true);
  assert.equal(recordCase({ ...base, kind: 'should', prompt: 'do a' }), false);
  assert.equal(
    recordCase({
      ...base,
      kind: 'task',
      prompt: 'write a',
      expect: [{ includes: 'a' }],
    }),
    true
  );
  const [entry] = loadCases({ root });
  assert.deepEqual(entry.routing.should, [
    { prompt: 'do a', source: 'failure', ref: 'JOV-1', added: '2026-11-29' },
  ]);
  assert.equal(entry.tasks[0].id, 'failure-1');
  assert.throws(
    () =>
      recordCase({
        ...base,
        kind: 'should',
        prompt: 'use sk-abcdefghijklmnop',
      }),
    /secret/
  );
  assert.throws(
    () => recordCase({ ...base, kind: 'task', prompt: 'x' }),
    /needs an --expect/
  );
  rmSync(root, { recursive: true, force: true });
});

test('recordFromReceipt sources a red receipt onto the cases that caught it', () => {
  const root = fixture({
    'scripts/skill-evals/cases/a.json': JSON.stringify({
      schema: 'jovie-skill-eval/v1',
      skill: 'a',
      routing: {},
      tasks: [
        {
          id: 't',
          prompt: 'go',
          expect: [{ includes: 'ok' }],
          source: 'golden',
        },
        {
          id: 'u',
          prompt: 'stop',
          expect: [{ includes: 'ok' }],
          source: 'golden',
        },
      ],
    }),
  });
  const ref = 'https://github.com/JovieInc/Jovie/actions/runs/1';
  const red = {
    schema: RECEIPT_SCHEMA,
    skill: 'a',
    verdict: 'no-lift',
    results: [
      { id: 't', with: { pass: false }, without: { pass: true } },
      { id: 'u', with: { pass: true }, without: { pass: true } },
    ],
    errors: [],
  };
  try {
    const first = recordFromReceipt({ root, receipts: red, ref });
    assert.deepEqual(first.recorded, [{ skill: 'a', id: 't', ref }]);
    assert.equal(first.proposals[0].verdict, 'no-lift');
    const data = JSON.parse(
      readFileSync(join(root, 'scripts/skill-evals/cases/a.json'), 'utf8')
    );
    assert.equal(data.tasks[0].failureRef, ref);
    assert.ok(data.tasks[0].failureAt);
    assert.equal(data.tasks[1].failureRef, undefined);
    assert.equal(
      recordFromReceipt({ root, receipts: red, ref }).recorded.length,
      0,
      'the same ref never records twice'
    );
    const transport = recordFromReceipt({
      root,
      receipts: {
        ...red,
        verdict: 'error',
        results: [
          {
            id: 't',
            with: { pass: false, error: 'relay 403' },
            without: { pass: false, error: 'relay 403' },
          },
        ],
      },
      ref,
    });
    assert.deepEqual(transport.recorded, []);
    assert.match(transport.proposals[0].cause, /re-run/);
    assert.equal(transport.proposals[0].verdict, 'error');
    const earned = recordFromReceipt({
      root,
      receipts: { ...red, verdict: 'earns-its-place' },
      ref,
    });
    assert.deepEqual(earned, { recorded: [], proposals: [] });
    assert.throws(
      () => recordFromReceipt(/** @type {any} */ ({ root, receipts: red })),
      /--ref is required/
    );
    assert.throws(
      () => recordFromReceipt({ root, receipts: { schema: 'other' }, ref }),
      /not a skill eval receipt/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('runUrl composes the GitHub run URL only in CI', () => {
  const base = {
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_REPOSITORY: 'JovieInc/Jovie',
  };
  assert.equal(
    runUrl({ ...base, GITHUB_RUN_ID: '42' }),
    'https://github.com/JovieInc/Jovie/actions/runs/42'
  );
  assert.equal(runUrl(base), null);
  assert.equal(runUrl({ GITHUB_RUN_ID: '42' }), null);
});

test('Tuesday delivery runs when the last executed eval is at least six days old', () => {
  const now = new Date('2026-12-08T00:14:00Z');
  const executed = ranAt => ({
    schema: RECEIPT_SCHEMA,
    status: 'executed',
    ranAt,
    results: [{ id: 'case' }],
  });
  const old = executed('2026-12-01T00:14:00Z');
  const recent = executed('2026-12-06T00:14:00Z');
  const skip = {
    schema: RECEIPT_SCHEMA,
    status: 'skipped-not-due',
    ranAt: '2026-12-07T00:14:00Z',
  };

  assert.equal(shouldRun({ now, previous: old }), true);
  assert.equal(shouldRun({ now, previous: recent }), false);
  assert.equal(shouldRun({ now, previous: [old, skip] }), true);
  assert.equal(shouldRun({ now, previous: [old, recent] }), false);
  assert.equal(
    shouldRun({ now, previous: [recent, { ...recent, verdict: 'error' }] }),
    true
  );
  assert.equal(shouldRun({ now, previous: skip }), true);
  assert.equal(shouldRun({ now }), true);
  assert.equal(
    shouldRun({ now, previous: executed('2026-12-02T00:14:00Z') }),
    true
  );
  assert.equal(
    shouldRun({ now, previous: executed('2026-12-02T00:14:01Z') }),
    false
  );
  assert.equal(
    shouldRun({ now, previous: { ...recent, status: undefined } }),
    false
  );
  assert.equal(shouldRun({ now, previous: old, weekday: '1' }), false);
  assert.equal(shouldRun({ now, previous: recent, weekday: '2' }), true);
  assert.equal(shouldRun({ now, previous: recent, force: true }), true);
});
