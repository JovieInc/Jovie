// ci-lane: script-contract-node group=gate
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { normalizeText, writeManifest } from './homepage-capture.mjs';
import {
  Budget,
  EXIT,
  loadCapture,
  runPair,
  summaryMarkdown,
} from './homepage-pair.mjs';
import {
  decidePair,
  PAIR_POLICY,
  PAIR_SCHEMA,
  parsePairSample,
  planJobs,
  summarizePersona,
} from './homepage-pair-policy.mjs';
import { ARCHETYPES } from './rubric.mjs';

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function fakeCapture(sha, text, pixels = text) {
  const out = mkdtempSync(join(tmpdir(), 'homepage-capture-'));
  dirs.push(out);
  const views = ['desktop', 'phone'].map(name => {
    writeFileSync(join(out, `${name}.png`), `${name}:${pixels}`);
    return {
      name,
      file: `${name}.png`,
      width: name === 'desktop' ? 1280 : 390,
    };
  });
  writeManifest(out, { sha, url: 'http://localhost:3230/', views, text });
  return loadCapture(out);
}

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const encode = ([path]) => ({ mime: 'image/jpeg', bytes: Buffer.from(path) });
const route = { model: 'test-model' };
const side = (pStart, objections = []) => ({ pStart, objections });

/**
 * A judge that reads which lettered page carries the challenger's text and
 * answers through `score(persona, headIs)`. It sees only the prompt, as the
 * real model does.
 */
function judge(score, usd = 0.001) {
  const calls = [];
  const call = async ({ content }) => {
    const prompt = content[0].text;
    const headIs = /<page-a-text>[^<]*CHALLENGER/u.test(prompt) ? 'A' : 'B';
    const persona = ARCHETYPES.find(p => prompt.includes(p.brief));
    calls.push({
      persona: persona.id,
      headIs,
      images: content.filter(c => c.type === 'image_url').length,
    });
    const { head, base, prefer } = score(persona, headIs);
    const answer = {
      pageA: headIs === 'A' ? head : base,
      pageB: headIs === 'A' ? base : head,
      prefer:
        prefer === 'tie'
          ? 'tie'
          : prefer === 'head'
            ? headIs
            : headIs === 'A'
              ? 'B'
              : 'A',
      reason: 'judged',
    };
    return {
      text: JSON.stringify(answer),
      usage: { neurons: (usd / 0.011) * 1000 },
    };
  };
  return { call, calls };
}

const champion = () => fakeCapture(SHA_A, 'CHAMPION homepage. Start free.');
const challenger = () => fakeCapture(SHA_B, 'CHALLENGER homepage. Start free.');

test('schema asks for both pages, a preference and a reason', () => {
  assert.deepEqual(PAIR_SCHEMA.required, [
    'pageA',
    'pageB',
    'prefer',
    'reason',
  ]);
});

test('plan alternates the challenger between A and B for every persona', () => {
  const jobs = planJobs(ARCHETYPES, 4);
  assert.equal(jobs.length, ARCHETYPES.length * 4);
  for (const persona of ARCHETYPES) {
    const order = jobs
      .filter(j => j.personaId === persona.id)
      .map(j => j.headIs);
    assert.deepEqual(order, ['B', 'A', 'B', 'A']);
  }
});

test('a sample maps letters back to champion and challenger', () => {
  const raw = { pageA: side(0.2), pageB: side(0.5), prefer: 'B', reason: 'x' };
  const asB = parsePairSample(raw, 'B');
  assert.equal(asB.pHead, 0.5);
  assert.equal(asB.pBase, 0.2);
  assert.equal(asB.prefer, 'head');
  const asA = parsePairSample(raw, 'A');
  assert.equal(asA.pHead, 0.2);
  assert.equal(asA.prefer, 'base');
  assert.throws(
    () => parsePairSample({ ...raw, pageA: side(1.4) }, 'A'),
    /out of range/u
  );
  assert.throws(() => parsePairSample({ ...raw, prefer: 'C' }, 'A'), /prefer/u);
});

test('a clearly better challenger promotes, and every call sees four images', async () => {
  const { call, calls } = judge(persona =>
    persona.control
      ? { head: side(0.05), base: side(0.05), prefer: 'tie' }
      : { head: side(0.4), base: side(0.25), prefer: 'head' }
  );
  const receipt = await runPair({
    base: champion(),
    head: challenger(),
    call,
    encode,
    route,
  });
  assert.equal(receipt.verdict, 'promote', receipt.reasons.join('; '));
  assert.equal(
    receipt.samples.length,
    ARCHETYPES.length * PAIR_POLICY.samplesPerPersona
  );
  assert.ok(calls.every(c => c.images === 4));
  assert.equal(EXIT[receipt.verdict], 0);
  assert.match(summaryMarkdown(receipt), /promote/u);
});

test('position bias alone cancels out and holds', async () => {
  // This judge always prefers page A and scores A higher, whatever is on it.
  const { call } = judge((persona, headIs) => {
    const a = side(persona.control ? 0.1 : 0.4);
    const b = side(persona.control ? 0.05 : 0.25);
    return headIs === 'A'
      ? { head: a, base: b, prefer: 'head' }
      : { head: b, base: a, prefer: 'base' };
  });
  const receipt = await runPair({
    base: champion(),
    head: challenger(),
    call,
    encode,
    route,
  });
  assert.equal(receipt.verdict, 'hold');
  assert.equal(receipt.meanDelta, 0);
});

test('a new blocker on the challenger rejects even when scores rise', async () => {
  const blocker = {
    text: 'pricing is hidden',
    category: 'trust',
    severity: 'blocker',
  };
  const { call } = judge(persona =>
    persona.id === 'skeptic'
      ? { head: side(0.5, [blocker]), base: side(0.3), prefer: 'head' }
      : {
          head: side(persona.control ? 0.05 : 0.45),
          base: side(persona.control ? 0.05 : 0.3),
          prefer: 'head',
        }
  );
  const receipt = await runPair({
    base: champion(),
    head: challenger(),
    call,
    encode,
    route,
  });
  assert.equal(receipt.verdict, 'reject');
  assert.match(receipt.reasons[0], /skeptic \(trust\)/u);
});

test('a clearly worse challenger rejects', async () => {
  const { call } = judge(persona =>
    persona.control
      ? { head: side(0.05), base: side(0.05), prefer: 'tie' }
      : { head: side(0.15), base: side(0.35), prefer: 'base' }
  );
  const receipt = await runPair({
    base: champion(),
    head: challenger(),
    call,
    encode,
    route,
  });
  assert.equal(receipt.verdict, 'reject');
  assert.equal(EXIT.reject, 1);
});

test('an eager control persona holds: the judge is not discriminating', async () => {
  const { call } = judge(() => ({
    head: side(0.6),
    base: side(0.4),
    prefer: 'head',
  }));
  const receipt = await runPair({
    base: champion(),
    head: challenger(),
    call,
    encode,
    route,
  });
  assert.equal(receipt.verdict, 'hold');
  assert.match(receipt.reasons.join(' '), /control persona/u);
});

test('broken judge answers are excluded and the rule holds, never promotes', async () => {
  const call = async () => ({ text: 'not json', usage: {} });
  const receipt = await runPair({
    base: champion(),
    head: challenger(),
    call,
    encode,
    route,
  });
  assert.equal(receipt.verdict, 'hold');
  assert.equal(
    receipt.failures.length,
    ARCHETYPES.length * PAIR_POLICY.samplesPerPersona
  );
});

test('the spend cap is checked before every call and stops the run as a hold', async () => {
  const { call, calls } = judge(
    persona =>
      persona.control
        ? { head: side(0.05), base: side(0.05), prefer: 'tie' }
        : { head: side(0.5), base: side(0.2), prefer: 'head' },
    0.1
  );
  const policy = { ...PAIR_POLICY, concurrency: 1 };
  const receipt = await runPair({
    base: champion(),
    head: challenger(),
    call,
    encode,
    route,
    policy,
    maxUsd: 0.25,
  });
  assert.equal(calls.length, 3);
  assert.equal(receipt.verdict, 'hold');
  assert.equal(receipt.budgetStopped, true);
  assert.match(receipt.reasons[0], /spend cap/u);
  const budget = new Budget(0.1);
  assert.equal(budget.admit(), true);
  budget.charge(0.1);
  assert.equal(budget.admit(), false);
});

test('identical captures cost nothing', async () => {
  const { call, calls } = judge(() => ({
    head: side(0.5),
    base: side(0.5),
    prefer: 'tie',
  }));
  const a = fakeCapture(SHA_A, 'same page');
  const b = fakeCapture(SHA_B, 'same page');
  const receipt = await runPair({ base: a, head: b, call, encode, route });
  assert.equal(receipt.verdict, 'same');
  assert.equal(calls.length, 0);
});

test('an A-A run that does not hold marks the judge unsound', async () => {
  // Identical pages, so the judge cannot see the challenger; this one's noise
  // happens to line up with the plan's order (page B, then page A, per buyer).
  const head = challenger();
  let n = 0;
  const call = async ({ content }) => {
    const control = content[0].text.includes(
      ARCHETYPES.find(p => p.control).brief
    );
    const better = n++ % 2 === 0 ? 'B' : 'A';
    const hi = side(control ? 0.05 : 0.5);
    const lo = side(control ? 0.05 : 0.1);
    const answer = {
      pageA: better === 'A' ? hi : lo,
      pageB: better === 'B' ? hi : lo,
      prefer: better,
      reason: 'noise',
    };
    return { text: JSON.stringify(answer), usage: {} };
  };
  const policy = { ...PAIR_POLICY, concurrency: 1 };
  const receipt = await runPair({
    base: head,
    head,
    call,
    encode,
    route,
    policy,
    aa: true,
  });
  assert.equal(receipt.mode, 'aa');
  assert.equal(receipt.verdict, 'judge-unsound');
  assert.equal(EXIT[receipt.verdict], 3);
});

test('a tampered capture is refused', () => {
  const capture = fakeCapture(SHA_A, 'page');
  writeFileSync(capture.views[0].path, 'swapped');
  assert.throws(
    () => loadCapture(join(capture.views[0].path, '..')),
    /does not match/u
  );
});

test('decide holds on thin samples and with no ICP personas', () => {
  const thin = summarizePersona('working-artist', false, [], PAIR_POLICY);
  assert.equal(decidePair([thin]).verdict, 'hold');
  assert.equal(decidePair([]).verdict, 'hold');
});

test('capture text keeps lines and drops blank runs', () => {
  assert.equal(
    normalizeText('  Hello   world \n\n\n Start  free '),
    'Hello world\nStart free'
  );
  assert.equal(normalizeText('x'.repeat(10), 4), 'xxxx');
});
