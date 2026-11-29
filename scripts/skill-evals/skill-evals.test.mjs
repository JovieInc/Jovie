// Tests for skill routing evals and the live ablation runner.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  evaluateSkill,
  grade,
  makeWorkspace,
  parseStream,
  planRuns,
} from './live.mjs';
import { recordCase } from './record.mjs';
import { buildRanker, loadCases, runRouting, tokens } from './route.mjs';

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

test('parseStream reads the result and Skill calls', () => {
  const stdout = [
    JSON.stringify({
      type: 'assistant',
      message: {
        content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'a' } }],
      },
    }),
    'not json',
    JSON.stringify({ type: 'result', result: 'Done.' }),
  ].join('\n');
  assert.deepEqual(parseStream(stdout), { text: 'Done.', skills: ['a'] });
});

test('grade applies each rule and skips skillInvoked without the skill', () => {
  const run = { text: 'A clear headline', skills: ['plugin:copywriting'] };
  const expect = [
    { skillInvoked: true },
    { includes: 'headline' },
    { excludes: 'unlock' },
    { regex: '^a clear' },
  ];
  const opts = { skill: 'copywriting', available: true };
  assert.equal(grade(run, expect, opts).pass, true);
  const off = grade({ text: 'x', skills: [] }, [{ skillInvoked: true }], {
    skill: 'copywriting',
    available: false,
  });
  assert.equal(off.pass, false, 'a run with nothing checked does not pass');
  assert.throws(() => grade(run, [{ nope: 1 }], opts), /unknown expectation/);
});

test('makeWorkspace leaves out the ablated skill and repo hooks', () => {
  const root = fixture({
    '.claude/skills/a/SKILL.md': skill('a'),
    '.claude/skills/b/SKILL.md': skill('b'),
    '.claude/hooks/session-start.sh': 'pnpm install',
    '.claude/settings.json': '{}',
    'README.md': 'hi',
  });
  const dir = makeWorkspace({ root, without: ['.claude/skills/a/SKILL.md'] });
  assert.equal(existsSync(join(dir, '.claude/skills/a')), false);
  assert.equal(existsSync(join(dir, '.claude/skills/b/SKILL.md')), true);
  assert.equal(existsSync(join(dir, 'README.md')), true);
  // Repo hooks and settings never run inside an eval.
  assert.equal(existsSync(join(dir, '.claude/hooks')), false);
  assert.equal(existsSync(join(dir, '.claude/settings.json')), false);
  rmSync(dir, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

test('evaluateSkill compares runs with and without the skill', () => {
  const root = fixture({
    '.claude/skills/a/SKILL.md': skill('a'),
    'scripts/skill-evals/cases/a.json': JSON.stringify({
      schema: 'jovie-skill-eval/v1',
      skill: 'a',
      routing: {},
      tasks: [{ id: 't', prompt: 'go', expect: [{ includes: 'ok' }] }],
    }),
  });
  const run = ({ cwd }) => ({
    text: existsSync(join(cwd, '.claude/skills/a')) ? 'ok' : 'meh',
    skills: [],
  });
  const receipt = evaluateSkill({ root, skill: 'a', model: 'm', run });
  rmSync(root, { recursive: true, force: true });
  assert.deepEqual(receipt.summary, { with: 1, without: 0, lift: 1 });
  assert.equal(receipt.verdict, 'earns-its-place');
});

test('planRuns counts two runs per task and refuses past the cap', () => {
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
    assert.deepEqual(planRuns({ root, maxRuns: 4 }), {
      skills: ['a'],
      runs: 4,
    });
    assert.throws(() => planRuns({ root, maxRuns: 3 }), /4 runs planned/);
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
