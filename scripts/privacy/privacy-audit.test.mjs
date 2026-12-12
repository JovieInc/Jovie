import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  config,
  DESIGN_SOURCE,
  grade,
  loadCases,
  parseVerdict,
  resolveModel,
  score,
} from './privacy-audit.mjs';

test('design source files score as private whatever their content', () => {
  for (const p of [
    'a/home.pen',
    'b/brand.fig',
    'c/x.sketch',
    'd/set.blend',
    '.pencil/backup/x',
  ]) {
    assert.ok(DESIGN_SOURCE.test(p), p);
    assert.ok(score(p, '').score >= 10, p);
  }
  assert.equal(DESIGN_SOURCE.test('apps/web/lib/open.ts'), false);
});

test('transcripts, relays, session ids and memory tags score high', () => {
  assert.ok(
    score('notes/a.md', 'Human: hi there\nAssistant: hello\n').score >= 6
  );
  assert.ok(score('x.md', 'from session_01LYHpeZK269tQKeJoCZTp5L').score >= 3);
  assert.ok(score('x.md', '- [stated] likes tea').score >= 3);
  assert.ok(score('x.md', '<cited id="cmsg_1" author="user">').score >= 3);
});

test('code and fixtures that handle chat roles stay quiet', () => {
  assert.equal(score('apps/web/lib/chat.ts', "role: 'user'").score, 0);
  const text = '{"role":"user"}{"role":"assistant"}{"role":"user"}';
  const fixture = score('apps/web/tests/fixtures/chat.json', text).score;
  assert.ok(
    fixture < score('exports/chat.json', text).score,
    'fixtures weigh half'
  );
  assert.ok(fixture < 6, 'a fixture never reaches the hard-fail score alone');
});

test('parseVerdict accepts only known categories and clamps confidence', () => {
  assert.deepEqual(
    parseVerdict(
      'ok {"category":"chat-transcript","confidence":2,"reason":"log"}'
    ),
    {
      category: 'chat-transcript',
      confidence: 1,
      reason: 'log',
    }
  );
  assert.equal(
    parseVerdict('{"category":"secret-sauce","confidence":1}'),
    null
  );
  assert.equal(parseVerdict('no json'), null);
});

test('rules alone catch every synthetic private case and flag no public one', () => {
  const results = loadCases('')
    .filter(c => c.layer !== 'lint')
    .map(c => ({
      id: c.id,
      expect: c.expect,
      flagged: score(c.path, c.text).score >= 3,
    }));
  const g = grade(results);
  assert.equal(g.precision, 1, `false positives: ${g.misses}`);
  assert.equal(g.recall, 1, `misses: ${g.misses}`);
});

test('audit model resolves from the model map as the best of its family, never a pin', () => {
  assert.ok(config.model, 'the real map provides a model');
  assert.ok(config.usdPerMillion.input > 0 && config.usdPerMillion.output > 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'privacy-map-'));
  const map = path.join(dir, 'map.json');
  fs.writeFileSync(
    map,
    JSON.stringify({
      models: [
        {
          id: 'a',
          family: 'fam',
          pool: 'p',
          model: 'x/old',
          quality: 70,
          list_price_in: 1,
          list_price_out: 2,
        },
        {
          id: 'b',
          family: 'fam',
          pool: 'p',
          model: 'x/new',
          quality: 90,
          list_price_in: 3,
          list_price_out: 4,
        },
        {
          id: 'c',
          family: 'fam',
          pool: 'other',
          model: 'x/elsewhere',
          quality: 99,
        },
      ],
    })
  );
  const r = resolveModel({ modelFamily: 'fam', modelPool: 'p' }, map);
  assert.equal(r.model, 'x/new');
  assert.deepEqual(r.usdPerMillion, { input: 3, output: 4 });
  assert.throws(() =>
    resolveModel({ modelFamily: 'none', modelPool: 'p' }, map)
  );
  const raw = fs.readFileSync(
    new URL('./config.json', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(
    raw,
    /"model"\s*:/,
    'config names a family, not a model id'
  );
});
