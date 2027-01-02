import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  mergeNativeCaptures,
  nativeShards,
} from '../../../.github/scripts/pr-visual-native-shards.mjs';
import { nativeVisualSurfaces } from '../../../.github/scripts/pr-visual-native-surfaces.mjs';

const all = Object.keys(nativeVisualSurfaces);

test('one Mac takes a small set, and none is asked for when nothing changed', () => {
  assert.deepEqual(nativeShards([]), []);
  assert.deepEqual(nativeShards(['ios-shell']), [['ios-shell']]);
});

test('every screen is taken once, by Macs with an even load', () => {
  const shards = nativeShards(all);
  assert.ok(shards.length > 1);
  assert.deepEqual(shards.flat().sort(), [...all].sort());
  for (const shard of shards) assert.ok(shard.length <= 50, `${shard.length}`);
  const where = new Map();
  shards.forEach((shard, index) => {
    for (const screen of shard) {
      const { platform, test: name } = nativeVisualSurfaces[screen];
      const key = platform === 'macos' ? platform : name;
      assert.equal(where.get(key) ?? index, index, `${key} runs on two Macs`);
      where.set(key, index);
    }
  });
});

test('the Macs join into one set, and only from one commit', () => {
  const from = mkdtempSync(join(tmpdir(), 'native-parts-'));
  const to = join(from, '..', `${from.split('/').pop()}-joined`);
  const part = (name, sourceSha, screen) => {
    mkdirSync(join(from, name));
    writeFileSync(join(from, name, `${screen}.png`), screen);
    writeFileSync(
      join(from, name, 'manifest.json'),
      JSON.stringify({ sourceSha, nativeCaptures: [{ screen }] })
    );
  };
  part('a', 'one', all[0]);
  part('b', 'one', all[1]);
  mergeNativeCaptures(from, to);
  assert.deepEqual(
    JSON.parse(readFileSync(join(to, 'manifest.json'), 'utf8')),
    {
      sourceSha: 'one',
      nativeCaptures: [{ screen: all[0] }, { screen: all[1] }],
    }
  );
  assert.ok(existsSync(join(to, `${all[1]}.png`)));
  part('c', 'two', all[2]);
  assert.throws(() => mergeNativeCaptures(from, to), /one commit/);
  part('d', 'one', all[0]);
  assert.throws(
    () => mergeNativeCaptures(from, to),
    /Unexpected native picture/
  );
});
