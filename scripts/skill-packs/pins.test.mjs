import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
import { computeSkillFolderHash } from '../skill-governance-guard.mjs';
import { runFreshness, updatePins } from './freshness.mjs';

const BASE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const source = 'vercel-labs/web-interface-guidelines';
const handbookPath = `docs/vendor/${source}/command.md`;
const pinsPath = 'docs/vendor/vercel-labs/pins.json';
const hash = text => createHash('sha256').update(text).digest('hex');
const tree = content =>
  new Map([['command.md', { mode: '100644', data: Buffer.from(content) }]]);

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'skill-pin-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, content) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  write(handbookPath, 'v1\n');
  const pack = {
    name: 'handbook',
    source,
    handbook: source,
    upstreamPath: '',
    localPaths: [`docs/vendor/${source}`],
    ref: BASE,
    scope: { include: ['command.md'] },
    computedHash: computeSkillFolderHash(join(root, `docs/vendor/${source}`)),
  };
  const pins = {
    version: 1,
    issue: 'existing-review',
    handbooks: {
      [source]: {
        ref: BASE,
        path: handbookPath,
        sourcePath: 'command.md',
        sha256: hash('v1\n'),
        note: 'Keep this note.',
      },
      other: { note: 'Unrelated handbook metadata.' },
    },
  };
  write(
    'scripts/skill-packs/packs.json',
    JSON.stringify({ version: 1, packs: [pack] })
  );
  write(pinsPath, JSON.stringify(pins));
  return { root, pack, pins, write };
}

const run = root =>
  runFreshness({
    root,
    apply: true,
    now: new Date('2026-12-07T00:00:00Z'),
    resolveHead: () => HEAD,
    readTrees: () => ({ [BASE]: tree('v1\n'), [HEAD]: tree('v2\n') }),
  });

test('handbook updates move ref, file checksum and reference-pack hash together', async t => {
  const { root, pack, pins } = fixture(t);
  const receipt = await run(root);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.changed, true);
  assert.equal(readFileSync(join(root, handbookPath), 'utf8'), 'v2\n');
  const updatedPins = JSON.parse(readFileSync(join(root, pinsPath), 'utf8'));
  assert.equal(updatedPins.handbooks[source].ref, HEAD);
  assert.equal(updatedPins.handbooks[source].sha256, hash('v2\n'));
  assert.equal(updatedPins.handbooks[source].note, pins.handbooks[source].note);
  assert.deepEqual(updatedPins.handbooks.other, pins.handbooks.other);
  assert.equal(updatedPins.issue, pins.issue);
  const updatedPack = JSON.parse(
    readFileSync(join(root, 'scripts/skill-packs/packs.json'), 'utf8')
  ).packs[0];
  assert.equal(updatedPack.ref, HEAD);
  assert.equal(updatedPack.previousRef, BASE);
  assert.equal(
    updatedPack.computedHash,
    computeSkillFolderHash(join(root, pack.localPaths[0]))
  );
  assert.notEqual(updatedPack.computedHash, pack.computedHash);
});

test('handbook source, path, ref and scope mismatches fail before modifying local files', async t => {
  for (const change of [
    { source: 'example/other' },
    { handbook: 'example/other' },
    { ref: HEAD },
    { localPaths: ['docs/vendor/wrong-directory'] },
    { scope: { include: ['**'] } },
  ]) {
    const { root, pack, write } = fixture(t);
    write(
      'scripts/skill-packs/packs.json',
      JSON.stringify({ version: 1, packs: [{ ...pack, ...change }] })
    );
    const before = readFileSync(join(root, pinsPath), 'utf8');
    const receipt = await run(root);
    assert.equal(receipt.ok, false);
    assert.equal(receipt.changed, false);
    assert.equal(readFileSync(join(root, handbookPath), 'utf8'), 'v1\n');
    assert.equal(readFileSync(join(root, pinsPath), 'utf8'), before);
  }
});

test('tampered reference-pack content cannot be blessed as a routine upstream bump', async t => {
  const { root, write } = fixture(t);
  write(handbookPath, 'local unreviewed change\n');
  const receipt = await run(root);
  assert.equal(receipt.ok, false);
  assert.match(receipt.packs[0].detail, /differs from its reviewed hash/);
  assert.equal(
    readFileSync(join(root, handbookPath), 'utf8'),
    'local unreviewed change\n'
  );
});

test('handbook checksum remains enforced even without an aggregate pack hash', async t => {
  const { root, pack, write } = fixture(t);
  delete pack.computedHash;
  write(
    'scripts/skill-packs/packs.json',
    JSON.stringify({ version: 1, packs: [pack] })
  );
  write(handbookPath, 'tampered\n');
  const receipt = await run(root);
  assert.equal(receipt.ok, false);
  assert.match(receipt.packs[0].detail, /handbook content differs/);
});

test('a pin update rejects invalid provenance before writing either pin file', async t => {
  const { root, pack } = fixture(t);
  const before = readFileSync(join(root, pinsPath), 'utf8');
  await assert.rejects(updatePins(root, pack, 'main'), /invalid updated ref/);
  assert.equal(readFileSync(join(root, pinsPath), 'utf8'), before);
  assert.equal(pack.ref, BASE);
});
