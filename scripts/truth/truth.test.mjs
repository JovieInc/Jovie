import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildCorpus,
  fingerprint,
  harvestQuotes,
  parseModelOutput,
  validateFindings,
} from './dream.mjs';
import {
  compareToBase,
  loadTruth,
  parseTruth,
  renderTruth,
  validateTruth,
} from './registry.mjs';

const truth = loadTruth();
const clone = t => structuredClone(t);

test('the truth file is valid and covers every section', () => {
  assert.deepEqual(validateTruth(truth), []);
  for (const section of Object.keys(truth.header.sections))
    assert.ok(
      truth.entries.some(e => e.section === section),
      `no line in ${section}`
    );
});

test('TRUTH.md is rendered from truth.jsonl', () => {
  const md = readFileSync(
    new URL('../../canon/TRUTH.md', import.meta.url),
    'utf8'
  );
  assert.equal(md, renderTruth(truth));
});

test('a founder line cannot change without newer founder words', () => {
  const head = clone(truth);
  head.entries[0].statement = 'Jovie is a tool for everyone.';
  assert.match(
    compareToBase(truth, head).join('\n'),
    /without newer founder words/
  );
  head.entries[0].words.push({
    text: 'new words',
    verbatim: true,
    date: '2099-01-01',
    where: 'call',
  });
  assert.deepEqual(compareToBase(truth, head), []);
});

test('the launch flag gate can be restored to the already cited founder quote', () => {
  const base = clone(truth);
  const entry = base.entries.find(e => e.id === 'wont.flags-prelaunch');
  entry.statement =
    'No feature flags on launch or core work before launch: changes ship live or stay a draft.';
  assert.deepEqual(compareToBase(base, truth), []);

  const head = clone(truth);
  const changed = head.entries.find(e => e.id === entry.id);
  changed.status = 'retired';
  assert.match(
    compareToBase(base, head).join('\n'),
    /without newer founder words/
  );

  changed.status = entry.status;
  changed.statement = 'Launch flags are allowed after internal testing.';
  assert.match(
    compareToBase(base, head).join('\n'),
    /without newer founder words/
  );
});

test('the north-star line can restore the already cited walk-away test', () => {
  const base = clone(truth);
  const entry = base.entries.find(e => e.id === 'identity.north-star');
  entry.statement =
    "Jovie solves the creator's bandwidth problem: the creator keeps doing the real thing while Jovie builds a content universe around them and keeps every channel full.";
  assert.deepEqual(compareToBase(base, truth), []);

  const head = clone(truth);
  head.entries.find(e => e.id === entry.id).status = 'retired';
  assert.match(
    compareToBase(base, head).join('\n'),
    /without newer founder words/
  );
});

test('the success test uses the existing verbatim founder quote', () => {
  const base = clone(truth);
  const entry = base.entries.find(e => e.id === 'horizon.value-test');
  const quote = entry.words[0];

  assert.equal(entry.statement, `Success test: “${quote.text}”`);
  entry.statement =
    'Success test: a creator stays more valuable even after they stop using Jovie, like $5K a month becoming $10K a month and staying there.';
  assert.deepEqual(compareToBase(base, truth), []);

  const head = clone(truth);
  const changed = head.entries.find(e => e.id === entry.id);
  changed.statement = 'Success test: a creator can command more every month.';
  assert.match(
    compareToBase(base, head).join('\n'),
    /without newer founder words/
  );

  changed.statement = `Success test: “${quote.text}”`;
  changed.words[0].where = 'unverified source';
  assert.match(
    compareToBase(base, head).join('\n'),
    /without newer founder words/
  );
});

test('a founder line cannot be removed or turned into signal', () => {
  const removed = clone(truth);
  removed.entries.shift();
  assert.match(
    compareToBase(truth, removed).join('\n'),
    /founder line removed/
  );
  const flipped = clone(truth);
  Object.assign(flipped.entries[0], { origin: 'signal', kind: 'floor' });
  assert.match(
    compareToBase(truth, flipped).join('\n'),
    /cannot become signal/
  );
});

test('signal may only add a floor to a never-section, with evidence', () => {
  const ok = clone(truth);
  ok.entries.push({
    id: 'wont.broken-links',
    section: 'wont',
    statement: 'Never ship a smart link that 404s.',
    origin: 'signal',
    kind: 'floor',
    evidence: { source: 'link monitor', date: '2026-12-05' },
    status: 'live',
  });
  assert.deepEqual(validateTruth(ok), []);
  const bad = clone(truth);
  bad.entries.push({
    id: 'identity.median',
    section: 'identity',
    statement: 'Jovie is a generic creator suite.',
    origin: 'signal',
    kind: 'floor',
    evidence: { source: 'survey', date: '2026-12-05' },
    status: 'live',
  });
  assert.match(validateTruth(bad).join('\n'), /signal floors live only in/);
});

test('parseTruth reports the bad line', () => {
  assert.throws(() => parseTruth('{}\n{nope'), /line 2/);
});

test('quotes are harvested from founder lines with their date', () => {
  const files = {
    'a.md':
      'EVENT: Tim White, 2026-10-29:\n"never ship a fake button" he said.\nplain "not a quote from him" line',
  };
  const quotes = harvestQuotes(Object.keys(files), f => files[f]);
  assert.equal(quotes[0].text, 'never ship a fake button');
  assert.equal(quotes[0].date, '2026-10-29');
});

test("a quote takes its own line's date, not a header date above it", () => {
  const files = {
    'c.md':
      'Last updated: 2026-10-31\nSource: Tim White, 2026-10-28 ("I can\'t afford a lawsuit")',
  };
  const quotes = harvestQuotes(Object.keys(files), f => files[f]);
  assert.equal(quotes[0].date, '2026-10-28');
});

test('Tim sees the source words, never a quote the model spliced', () => {
  const words = [
    {
      text: 'one source of truth... shipping them everywhere',
      date: '2026-12-05',
      where: 'x',
    },
  ];
  const { ranked } = validateFindings(
    [
      {
        kind: 'ignored-constraint',
        title: 'Drift',
        change: 'Merge the pages.',
        route: 'taste',
        quote:
          "one source of truth... shipping them everywhere ... can't be allowed to drift",
      },
    ],
    words
  );
  assert.equal(
    ranked[0].quote,
    'one source of truth... shipping them everywhere'
  );
});

test('redirect and alias pages are marked so they never read as duplicates', async () => {
  const { pageKind } = await import('./dream-model.mjs');
  assert.equal(
    pageKind("export { default } from '../../tipping/page';"),
    'alias'
  );
  assert.equal(
    pageKind(
      'export default async function P({ searchParams }: { searchParams?: Promise<Record<string, string>> }) {\n  redirect(APP_ROUTES.CHAT);\n}'
    ),
    'redirect'
  );
  assert.equal(
    pageKind(
      'export default function P() {\n  if (!ok) redirect("/");\n  return (\n    <Page />\n  );\n}'
    ),
    'page'
  );
});

test('model output parses from the schema object, a bare array or chatty text', () => {
  assert.deepEqual(parseModelOutput('{"findings":[{"a":1}]}'), [{ a: 1 }]);
  assert.deepEqual(parseModelOutput('[{"a":1}]'), [{ a: 1 }]);
  assert.deepEqual(parseModelOutput('here: [{"a":1}] done'), [{ a: 1 }]);
  assert.deepEqual(parseModelOutput('nothing'), []);
});

const cases = readFileSync(
  new URL('./evals/cases.jsonl', import.meta.url),
  'utf8'
)
  .split('\n')
  .filter(Boolean)
  .map(l => JSON.parse(l));
const corpus = buildCorpus({ truth, files: [] });

for (const c of cases) {
  test(`eval ${c.id}`, () => {
    const { ranked, dropped } = validateFindings([c.finding], corpus);
    if (c.expect === 'drop') {
      assert.equal(ranked.length, 0);
      assert.ok(dropped[0].why.includes(c.why), dropped[0].why.join(', '));
    } else {
      assert.equal(ranked.length, 1, JSON.stringify(dropped));
      assert.equal(`route:${ranked[0].route}`, c.expect);
    }
  });
}

test('a finding Tim rejected is never suggested again', () => {
  const f = cases.find(c => c.expect === 'route:codex').finding;
  const { ranked, dropped } = validateFindings([f], corpus, {
    rejected: new Set([fingerprint(f)]),
  });
  assert.equal(ranked.length, 0);
  assert.ok(dropped[0].why.includes('Tim already rejected this'));
});

test('a frontier launch triggers a dream; a non-frontier bump does not', async () => {
  const { frontierLaunches } = await import('./dream.mjs');
  const cap = latest => ({
    modelFamilies: {
      families: {
        'anthropic:opus': { latest: latest.opus },
        'openai:sol': { latest: latest.sol },
        'zai:glm': { latest: latest.glm },
      },
    },
  });
  const before = cap({
    opus: 'claude-opus-5.5',
    sol: 'gpt-6.1-sol',
    glm: 'glm-5.3',
  });
  assert.deepEqual(frontierLaunches(before, before), []);
  const glmOnly = cap({
    opus: 'claude-opus-5.5',
    sol: 'gpt-6.1-sol',
    glm: 'glm-5.4',
  });
  assert.deepEqual(frontierLaunches(before, glmOnly), []);
  const opus = cap({
    opus: 'claude-opus-6',
    sol: 'gpt-6.1-sol',
    glm: 'glm-5.3',
  });
  assert.deepEqual(frontierLaunches(before, opus), [
    { family: 'anthropic:opus', from: 'claude-opus-5.5', to: 'claude-opus-6' },
  ]);
});

test('Claude and OpenAI launch IDs survive the gate-to-receipt handoff', t => {
  const dir = mkdtempSync(join(tmpdir(), 'truth-dream-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const beforePath = join(dir, 'before.json');
  const gateOutput = join(dir, 'gate-output');
  const modelOutput = join(dir, 'model-output.json');
  const capacity = JSON.parse(
    readFileSync('ops/registry/capacity.json', 'utf8')
  );
  const families = capacity.modelFamilies.families;
  const expected = [
    {
      family: 'openai:sol',
      from: 'gpt-0-sol',
      to: families['openai:sol'].latest,
    },
    {
      family: 'anthropic:opus',
      from: 'claude-opus-0',
      to: families['anthropic:opus'].latest,
    },
  ];
  for (const { family, from } of expected) families[family].latest = from;
  writeFileSync(beforePath, JSON.stringify(capacity));
  writeFileSync(modelOutput, '{"findings":[]}');

  const env = {
    ...process.env,
    LINEAR_API_KEY: '',
    GITHUB_OUTPUT: gateOutput,
    GITHUB_STEP_SUMMARY: '',
  };
  /** @param {string[]} args @param {NodeJS.ProcessEnv} childEnv */
  const run = (args, childEnv) =>
    JSON.parse(
      execFileSync(process.execPath, ['scripts/truth/dream.mjs', ...args], {
        encoding: 'utf8',
        env: childEnv,
      })
    );

  const gate = run(['--gate', beforePath], env);
  assert.equal(gate.launch, true);
  const launchOutput = readFileSync(gateOutput, 'utf8')
    .split('\n')
    .find(line => line.startsWith('launches='));
  assert.ok(launchOutput);
  const launches = launchOutput.slice('launches='.length);
  assert.deepEqual(JSON.parse(launches), expected);

  const receipt = run(['--dry-run', '--model-output', modelOutput], {
    ...env,
    DREAM_REASON: gate.reason,
    DREAM_LAUNCHES: launches,
  });
  assert.deepEqual(receipt.launches, expected);
  assert.equal(receipt.reason, gate.reason);
  assert.equal(receipt.modelRoute, null);
  assert.ok(expected.every(launch => launch.to !== receipt.model));
});

test('the dream calls the sanctioned relay route with a strict schema', async () => {
  const { dream, parseModelOutput, ROUTE_ID } = await import('./dream.mjs');
  const { routeFor } = await import('../output-quality/judge-core.mjs');
  const route = routeFor(ROUTE_ID);
  assert.ok(route.model);
  /** @type {{ model: string, schema: any, maxTokens?: number, reasoningEffort?: string }[]} */
  const seen = [];
  const text = await dream('prompt', {
    model: route.model,
    call: async args => {
      seen.push(args);
      return { text: JSON.stringify({ findings: [{ title: 'x' }] }) };
    },
  });
  assert.equal(seen[0].model, route.model);
  assert.equal(seen[0].schema.required[0], 'findings');
  // room for the model's reasoning plus the answer (JOV-16729)
  assert.ok((seen[0].maxTokens ?? 0) >= 32_000);
  // The route model reasons at max by default and overran 32k on main (JOV-16729)
  assert.equal(seen[0].reasoningEffort, 'high');
  assert.deepEqual(parseModelOutput(text), [{ title: 'x' }]);
});

test('the founder-line ratchet holds against the base branch', t => {
  let base;
  try {
    const ref = process.env.TRUTH_BASE_REF || 'origin/main';
    const sha = execFileSync('git', ['merge-base', ref, 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    base = parseTruth(
      execFileSync('git', ['show', `${sha}:canon/truth.jsonl`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    );
  } catch {
    t.skip('no truth file on the base branch yet');
    return;
  }
  assert.deepEqual(compareToBase(base, truth), []);
});

test('the dream retries a truncated relay response once at low reasoning', async () => {
  const { dream } = await import('./dream-model.mjs');
  const { callRelay } = await import('../output-quality/judge-core.mjs');
  const answer = '{"findings":[]}';

  for (const retryFinishes of [true, false]) {
    const efforts = [];
    const result = dream('prompt', {
      model: 'm',
      call: args =>
        callRelay(
          /** @type {any} */ ({
            ...args,
            baseUrl: 'https://relay.invalid/v1',
            env: { WORKERS_AI_TOKEN: 't' },
            createClient: () => ({
              request: async (/** @type {any} */ req) => {
                efforts.push(req.body.reasoning_effort);
                const finished = retryFinishes && efforts.length === 2;
                return {
                  status: 200,
                  text: '',
                  json: () => ({
                    choices: [
                      {
                        finish_reason: finished ? 'stop' : 'length',
                        message: {
                          content: finished ? answer : '{"findings":[',
                        },
                      },
                    ],
                  }),
                };
              },
            }),
          })
        ),
    });

    if (retryFinishes) {
      assert.equal(await result, answer);
    } else {
      await assert.rejects(result, /finish_reason length/);
    }
    assert.deepEqual(efforts, ['high', 'low']);
  }
});

test('the relay sends reasoning_effort only when a caller asks for it', async () => {
  const { callRelay } = await import('../output-quality/judge-core.mjs');
  /** @type {any[]} */
  const bodies = [];
  const createClient = () => ({
    request: async (/** @type {any} */ req) => {
      bodies.push(req.body);
      return {
        status: 200,
        text: '',
        json: () => ({
          choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
        }),
      };
    },
  });
  const base = {
    model: 'm',
    content: 'c',
    schema: {},
    baseUrl: 'https://relay.invalid/v1',
    env: { WORKERS_AI_TOKEN: 't' },
    createClient,
  };
  await callRelay(/** @type {any} */ (base));
  await callRelay(/** @type {any} */ ({ ...base, reasoningEffort: 'high' }));
  assert.equal('reasoning_effort' in bodies[0], false);
  assert.equal(bodies[1].reasoning_effort, 'high');
});
