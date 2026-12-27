import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  changes,
  decode,
  encode,
  fingerprint,
  ratchet,
} from './look-report.mjs';
import { canSkip, superseded } from './look-target.mjs';
import { withinCap } from './look-visit.mjs';

test('skip only complete, unrelated diffs including old rename paths', () => {
  const diff = { status: 'ahead', files: [{ filename: 'docs/runbook.md' }] };
  assert.ok(canSkip(diff));
  assert.ok(!canSkip({ ...diff, files: Array(300).fill(diff.files[0]) }));
  diff.files[0].previous_filename = 'apps/web/app/page.tsx';
  assert.ok(!canSkip(diff));
  assert.ok(
    !canSkip({
      status: 'ahead',
      files: [{ filename: 'packages/ui/button.tsx' }],
    })
  );
});
test('superseded on alias movement even at the same SHA', () => {
  const live = { commitSha: 'a', deploymentId: 'one' };
  assert.equal(superseded(live, live), false);
  assert.ok(superseded(live, { ...live, deploymentId: 'two' }));
  assert.ok(superseded(live, { ...live, commitSha: 'b' }));
});
test('page cap leaves excess pages explicitly unmeasured', () => {
  const row = {};
  assert.ok(withinCap(259, row));
  assert.ok(!withinCap(260, row));
  assert.equal(row.problem, 'page cap');
});
test('baseline only shrinks on a complete measurement, new faults stay red', () => {
  assert.deepEqual(ratchet(['a', 'b'], ['b', 'c'], true), {
    fresh: ['c'],
    remaining: ['b'],
  });
  assert.deepEqual(ratchet(['a'], [], false).remaining, ['a']);
  assert.deepEqual(ratchet([], ['c'], true).remaining, []);
});

test('committed allowances are a subset of the base build', () => {
  const file = 'scripts/product-crawl/look-baseline.jsonl';
  const current = decode(readFileSync(file, 'utf8'));
  assert.equal(new Set(current).size, current.length);
  const base = spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], {
    encoding: 'utf8',
  });
  if (base.status !== 0) return;
  const previous = spawnSync('git', ['show', base.stdout.trim() + ':' + file], {
    encoding: 'utf8',
  });
  if (previous.status !== 0) return; // Initial introduction
  assert.deepEqual(ratchet(decode(previous.stdout), current, true).fresh, []);
});

test('fingerprints retain viewport and rule and distinguish elements', () => {
  const ids = ['main>h1', 'header>h1'].map(el =>
    fingerprint('/ chromium 390 h1-lines ' + el)
  );
  assert.notEqual(ids[0], ids[1]);
  assert.deepEqual(decode(encode(ids)), ids.sort());
});

test('artifact comparison ranks changed pages by their worst viewport', async t => {
  const sharp = createRequire(
    new URL('../../apps/web/package.json', import.meta.url)
  )('sharp');
  const dir = await mkdtemp(join(tmpdir(), 'look-compare-'));
  const next = join(dir, 'new');
  await mkdir(next);
  const image = (name, color) =>
    sharp({ create: { width: 10, height: 10, channels: 3, background: color } })
      .png()
      .toFile(name);
  const rows = [];
  for (const name of ['small', 'same', 'large']) {
    const file = name + '-0.png';
    await image(join(dir, file), 'white');
    if (name === 'small')
      await sharp(join(dir, file))
        .composite([
          {
            input: {
              create: { width: 1, height: 1, channels: 3, background: 'black' },
            },
          },
        ])
        .png()
        .toFile(join(next, file));
    else await image(join(next, file), name === 'same' ? 'white' : 'black');
    rows.push({
      path: '/' + name,
      done: true,
      out: next,
      prefix: name,
      shots: [{ file }],
    });
  }
  assert.deepEqual(
    (await changes(rows, dir)).map(s => s.split(' ')[0]),
    ['/large', '/small']
  );
  t.after(() => rm(dir, { recursive: true, force: true }));
});
