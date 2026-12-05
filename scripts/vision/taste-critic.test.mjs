import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readTasteLabels } from '../invariants/art-direction/taste-labels.mjs';
import {
  asrRules,
  bibleRules,
  buildCriticPrompt,
  CRITIC_MODEL,
  PRIVATE_BIBLE_ENV,
  parseCritic,
  reviewImage,
} from './taste-critic.mjs';

const IMAGE = 'docs/screenshots/taste-labels/images/release-hero-blurred.jpg';

test("the prompt carries the rules, Tim's exact words, and the subject image last", () => {
  const rows = readTasteLabels();
  const call = rows.find(r => r.id === 'release-hero-overlay');
  const { prompt, images } = buildCriticPrompt({
    subject: { image: IMAGE, text: 'Release hero' },
    calls: [{ row: call }],
  });
  assert.match(prompt, /## Public rules/u);
  assert.match(prompt, /type never sits over a person/u);
  assert.match(prompt, /ASR-036/u);
  assert.ok(prompt.includes(`"${call.words}"`));
  assert.match(prompt, /\[release-hero-overlay\] Tim: KILL/u);
  assert.equal(images.length, 2);
  assert.ok(images.at(-1).endsWith('release-hero-blurred.jpg'));
  assert.doesNotMatch(
    buildCriticPrompt({ subject: { image: IMAGE } }).prompt,
    /nearest calls/u
  );
});

test('parsing fails closed on anything unsupported', () => {
  const ctx = { callIds: ['dial-final'], asrIds: ['ASR-026'] };
  assert.deepEqual(
    parseCritic(
      '{"verdict":"kill","leanedOn":["ASR-026"],"reason":"text on art"}',
      ctx
    ),
    { ok: true, verdict: 'kill', leanedOn: ['ASR-026'], reason: 'text on art' }
  );
  assert.equal(
    parseCritic(
      '{"verdict":"keep","leanedOn":["[dial-final]","bible-1.6"]}',
      ctx
    ).leanedOn.length,
    2
  );
  for (const bad of [
    'looks great',
    '{"verdict":"maybe","leanedOn":["ASR-026"]}',
    '{"verdict":"keep","leanedOn":["made-up-call"]}',
    '{"verdict":"fix","leanedOn":["ASR-026"]}',
    '{"verdict":"keep",',
  ])
    assert.equal(parseCritic(bad, ctx).ok, false, bad);
});

test('a review runs on the subscription transport with retrieval, and fails closed when the transport fails', async () => {
  const seen = [];
  const transport = async request => {
    seen.push(request);
    return '{"verdict":"kill","leanedOn":["release-hero-overlay"],"reason":"text over art"}';
  };
  const result = await reviewImage({
    image: IMAGE,
    text: 'Release hero with blurred cover',
    id: 'release-hero-blurred',
    transport,
  });
  assert.equal(result.ok, true);
  assert.equal(result.verdict, 'kill');
  assert.equal(seen[0].model, CRITIC_MODEL);
  assert.match(CRITIC_MODEL, /^anthropic\//u);
  assert.ok(result.neighbors.length >= 1 && result.neighbors.length <= 12);
  assert.ok(!result.neighbors.includes('release-hero-blurred'));
  const rulesOnly = await reviewImage({
    image: IMAGE,
    mode: 'rules',
    transport,
  });
  assert.deepEqual(rulesOnly.neighbors, []);
  const failing = await reviewImage({
    image: IMAGE,
    transport: async () => {
      throw new Error('signed out');
    },
  });
  assert.equal(failing.ok, false);
  assert.equal((await reviewImage({ image: 'nope.png', transport })).ok, false);
  assert.ok(asrRules().length > 10);
});

test('the full bible comes from the private path when it is set', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bible-'));
  const file = join(dir, 'BIBLE.md');
  writeFileSync(
    file,
    '# Bible\n\n## 1. Hard rules\n\n1.1 Rule one.\n\n## 10. Golden example\n\nnot a rule\n'
  );
  const text = bibleRules(undefined, { [PRIVATE_BIBLE_ENV]: file });
  assert.match(text, /^## 1\. Hard rules/u);
  assert.doesNotMatch(text, /Golden example/u);
  assert.match(bibleRules(undefined, {}), /^## Public rules/u);
});
