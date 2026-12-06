import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DESIGN_SOURCE,
  grade,
  loadCases,
  parseVerdict,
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
