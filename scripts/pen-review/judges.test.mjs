import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { judgeCase, summarize } from '../design-ref-judge.mjs';
import { parseInterfaceRules, readInterfaceRules } from './interface-rules.mjs';
import { parseJudgeReply, personaPrompt, textInventory } from './judges.mjs';

test('judge reply parsing, persona prompts and inventory', () => {
  assert.deepEqual(
    parseJudgeReply(
      'ok ```{"material": true, "issue": "CTA hidden", "element": "button", "fix": "raise it"}```'
    ),
    { material: true, issue: 'CTA hidden', element: 'button', fix: 'raise it' }
  );
  assert.equal(parseJudgeReply('no json'), null);
  assert.throws(() => personaPrompt('nobody', {}, ''), /unknown persona/);
  const p = personaPrompt(
    'heritage-manager',
    { surface: 'S1', mission: 'm', audience: 'a' },
    '- x'
  );
  assert.match(p, /intended state|deliberately shows one state/);
  assert.match(
    textInventory({
      nodes: [
        { t: 'text', tx: 'B', x: 0, y: 2 },
        { t: 'text', tx: 'A', x: 0, y: 1 },
      ],
    }),
    /^- A\n- B/
  );
});

test('settled product decisions reach every judge prompt; none means no line', async () => {
  const { personaPrompt } = await import('./judges.mjs');
  const brief = {
    surface: 'S5',
    mission: 'm',
    audience: 'a',
    decisions: ['Invites are sent by the artist from their own Gmail.'],
  };
  assert.match(
    personaPrompt('premium-critic', brief, '- x'),
    /Settled product decisions.*own Gmail/
  );
  assert.doesNotMatch(
    personaPrompt('premium-critic', { surface: 'S5', mission: 'm' }, '- x'),
    /Settled product decisions/
  );
});

test('premium review applies the interface table and excludes skipped rules', () => {
  const prompt = personaPrompt(
    'premium-critic',
    { surface: 'Library', mission: 'Find work' },
    ''
  );
  assert.match(prompt, /jovie-gradient/);
  assert.doesNotMatch(prompt, /baseline-palette/);
});

const require = createRequire(import.meta.url);
const { messages } = require('../../apps/web/eslint-rules/ui-feel.js').meta;

test('every source is represented and each new rule names a real lint check', () => {
  const rules = readInterfaceRules();
  const sources = new Set(rules.map(({ id }) => id.split('-')[0]));
  assert.deepEqual(
    sources,
    new Set(['feel', 'type', 'baseline', 'vercel', 'jovie'])
  );
  for (const { id, status, owner } of rules) {
    if (status === 'new') {
      const check = owner.match(/\/ `(\w+)`$/)?.[1];
      assert.ok(
        Object.hasOwn(messages, check),
        id + ' needs a valid ui-feel check'
      );
    }
  }
});

test('missing status, missing owner and duplicate IDs fail table parsing', () => {
  const header =
    '| ID | Status | Owner or reason | Rule |\n| --- | --- | --- | --- |\n';
  const valid = '| feel-example | covered | Motion | Use motion tokens |';
  for (const input of [
    valid.replace('covered', ''),
    valid.replace('Motion', ''),
    valid + '\n' + valid,
  ])
    assert.throws(
      () => parseInterfaceRules(header + input),
      /Invalid interface rule/
    );
});

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG1sAAAAASUVORK5CYII=',
  'base64'
);

/** @param {import('node:test').TestContext} t */
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'ref-judge-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  /** @param {string} path @param {Buffer} bytes */
  async function artifact(path, bytes) {
    await writeFile(join(root, path), bytes);
    return { path, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  const output = await artifact('output.png', png);
  const reference = await artifact('reference.png', png);
  const facts = await artifact(
    'facts.json',
    Buffer.from(
      JSON.stringify({
        values: ['var(--color-text)', '#123456', '11px'],
        componentOwners: ['Button'],
        sizes: { header: 40 },
      })
    )
  );
  /** @type {Parameters<typeof judgeCase>[0]} */
  const entry = {
    id: 'example',
    surface: 'claim',
    split: 'held-out',
    gold: { label: 'violates', violation: 'Header is too short' },
    output,
    facts,
    pack: {
      references: [reference],
      tokens: ['var(--color-text)'],
      componentOwners: ['Button', 'Header'],
      sizes: { header: 48 },
    },
  };
  return { entry, root };
}

test('combines deterministic findings with one visual pass', async t => {
  const { entry, root } = await fixture(t);
  let calls = 0;
  const verdict = await judgeCase(entry, root, async (surface, images) => {
    calls++;
    assert.equal(surface, 'claim');
    assert.deepEqual(images, [png, png]);
    return JSON.stringify({
      score: 72,
      violations: ['The heading hierarchy differs'],
    });
  });
  assert.equal(calls, 1);
  assert.deepEqual(verdict, {
    label: 'violates',
    score: 72,
    violations: [
      'Off-token value: #123456',
      'Off-token value: 11px',
      'Missing shared component: Header',
      'Sizing contract: header must be 48px',
      'The heading hierarchy differs',
    ],
  });
  assert.equal(summarize([{ entry, verdict }]).accuracy, 1);
});

test('unavailable, changed, and malformed captures skip the provider', async t => {
  const { entry, root } = await fixture(t);
  let calls = 0;
  const judge = async () => {
    calls++;
    return '';
  };
  const changed = await judgeCase(
    { ...entry, output: { ...entry.output, sha256: 'invalid' } },
    root,
    judge
  );
  assert.equal(changed.label, 'missing-evidence');
  const malformed = await judgeCase(
    { ...entry, output: entry.facts },
    root,
    judge
  );
  assert.equal(malformed.label, 'missing-evidence');
  await rm(join(root, entry.output.path));
  const unavailable = await judgeCase(entry, root, judge);
  assert.equal(unavailable.label, 'missing-evidence');
  assert.equal(calls, 0);
});

test('provider errors and invalid replies are missing rather than accepted', async t => {
  const { entry, root } = await fixture(t);
  for (const judge of [
    async () => {
      throw new Error('provider unavailable');
    },
    async () => '{"score": 100, "violations": [""]}',
  ]) {
    const verdict = await judgeCase(entry, root, judge);
    assert.equal(verdict.label, 'missing-evidence');
    assert.equal(verdict.score, null);
    assert.deepEqual(summarize([{ entry, verdict }]), {
      total: 1,
      missingEvidence: 1,
      accuracy: null,
      falseAccepts: 0,
      falseRejects: 0,
    });
  }
});

test('counts false accepts and false rejects separately', async t => {
  const { entry, root } = await fixture(t);
  const matchingPack = {
    ...entry.pack,
    tokens: ['var(--color-text)', '#123456', '11px'],
    componentOwners: ['Button'],
    sizes: { header: 40 },
  };
  const judge = async () => '{"score": 100, "violations": []}';
  const accepted = await judgeCase(
    { ...entry, pack: matchingPack },
    root,
    judge
  );
  const rejected = await judgeCase(entry, root, judge);
  assert.equal(accepted.label, 'adheres');
  assert.equal(rejected.label, 'violates');
  assert.deepEqual(
    summarize([
      { entry, verdict: accepted },
      { entry: { ...entry, gold: { label: 'adheres' } }, verdict: rejected },
    ]),
    {
      total: 2,
      missingEvidence: 0,
      accuracy: 0,
      falseAccepts: 1,
      falseRejects: 1,
    }
  );
});

test('CLI reports a held-out capture failure without a baseline score', async t => {
  const { entry, root } = await fixture(t);
  const corpus = join(root, 'cases.jsonl');
  await writeFile(corpus, JSON.stringify(entry) + '\n');
  await rm(join(root, entry.output.path));
  const result = spawnSync(
    process.execPath,
    [
      new URL('../design-ref-judge.mjs', import.meta.url).pathname,
      '--all',
      '--corpus',
      corpus,
      '--captures',
      root,
    ],
    { encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.heldOut.total, 1);
  assert.equal(report.heldOut.accuracy, null);
  assert.equal(report.heldOut.missingEvidence, 1);
  assert.equal(report.cases[0].label, 'missing-evidence');
});
