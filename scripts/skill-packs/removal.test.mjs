import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { computeSkillFolderHash } from '../skill-governance-guard.mjs';
import { planMerge, runFreshness } from './freshness.mjs';
import { scopeTree } from './trees.mjs';

const BASE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const TREE = 'c'.repeat(40);
const source = 'example/skills';
const tree = entries =>
  new Map(
    Object.entries(entries).map(([path, text]) => [
      path,
      { mode: '100644', data: Buffer.from(text) },
    ])
  );

test('gstack updates retained prose without overwriting Jovie-owned sections or removing its referenced specialist', t => {
  const { root } = fixture(t);
  const file = 'review/checklist.md';
  const specialist = 'review/specialists/red-team.md';
  const local = 'Jovie still uses this checklist.\n';
  const manifest = JSON.parse(
    readFileSync(new URL('./packs.json', import.meta.url), 'utf8')
  );
  const { scope } = manifest.packs.find(pack => pack.name === 'gstack');
  const checklist = (timing, data) =>
    `## Review\n${timing}\n#### Data Safety\n${data}\n`;
  const upstream = revision =>
    `#### Gate Integrity\nUse upstream gate ${revision}.\n\n#### Timing-Dependent Tests\nUse upstream timer ${revision}.\n`;
  const ours = '#### Timing-Dependent Tests\nUse an injected clock.\n';
  const base = tree({
    [file]: checklist(upstream(1), 'Check deletes.'),
    [specialist]: local,
  });
  const theirs = tree({ [file]: checklist(upstream(2), 'Check updates.') });
  const plan = planMerge({
    baseTree: scopeTree(base, scope),
    oursTree: tree({
      [file]: checklist(ours, 'Check deletes.'),
      [specialist]: local,
    }),
    theirsTree: scopeTree(theirs, scope),
    scratch: root,
  });
  assert.deepEqual(plan.conflicts, []);
  assert.equal(
    plan.merged.get(file)?.data.toString(),
    checklist(ours, 'Check updates.')
  );
  assert.equal(plan.merged.get(specialist)?.data.toString(), local);
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'skill-removal-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const packs = [
    {
      name: 'bundle',
      source,
      ref: BASE,
      upstreamPath: 'skills',
      scope: { include: ['demo/**/*.md', 'retired/**/*.md'] },
      localPaths: ['docs/vendor/bundle'],
    },
    {
      name: 'other',
      source,
      ref: BASE,
      upstreamPath: 'skills/other',
      localPaths: ['.claude/skills/other'],
    },
  ];
  const write = (path, text) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write(
    'scripts/skill-packs/packs.json',
    JSON.stringify({ version: 1, packs })
  );
  write(
    'scripts/skill-packs/catalogs.json',
    JSON.stringify({
      version: 1,
      catalogs: [
        {
          source,
          root: 'skills',
          ref: BASE,
          skills: ['demo', 'retired', 'other'].map(name => ({
            path: `skills/${name}`,
            tree: TREE,
            disposition: 'managed',
            pack: name === 'other' ? 'other' : 'bundle',
            reason: 'Reviewed skill.',
          })),
        },
      ],
    })
  );
  write('docs/vendor/bundle/demo/SKILL.md', 'v1\n');
  write('docs/vendor/bundle/retired/SKILL.md', 'v1\n');
  write('.claude/skills/other/SKILL.md', 'v1\n');
  return { root, write };
}

for (const only of [undefined, 'bundle']) {
  test(`removing an admitted aggregate skill holds its pack${only ? ' with --only' : ' while an independent pack advances'}`, async t => {
    const { root } = fixture(t);
    const receipt = await runFreshness({
      root,
      apply: true,
      only,
      now: new Date('2026-12-07T00:00:00Z'),
      resolveHead: () => HEAD,
      readCatalog: () => {
        assert.equal(only, undefined, '--only must not fetch the full catalog');
        return new Map([
          ['skills/demo', TREE],
          ['skills/other', TREE],
        ]);
      },
      readTrees: (_source, _refs, path) =>
        path === 'skills'
          ? {
              [BASE]: tree({
                'demo/SKILL.md': 'v1\n',
                'retired/SKILL.md': 'v1\n',
              }),
              [HEAD]: tree({ 'demo/SKILL.md': 'v2\n' }),
            }
          : {
              [BASE]: tree({ 'SKILL.md': 'v1\n' }),
              [HEAD]: tree({ 'SKILL.md': 'v2\n' }),
            },
    });
    assert.equal(receipt.ok, false);
    assert.equal(
      receipt.packs.find(pack => pack.name === 'bundle').status,
      'moved'
    );
    assert.match(receipt.packs[0].detail, /retired\/SKILL.md/);
    for (const name of ['demo', 'retired'])
      assert.equal(
        readFileSync(join(root, `docs/vendor/bundle/${name}/SKILL.md`), 'utf8'),
        'v1\n'
      );
    const packs = JSON.parse(
      readFileSync(join(root, 'scripts/skill-packs/packs.json'), 'utf8')
    ).packs;
    assert.equal(packs.find(pack => pack.name === 'bundle').ref, BASE);
    if (!only) {
      assert.equal(
        receipt.packs.find(pack => pack.name === 'other').status,
        'bumped'
      );
      assert.equal(packs.find(pack => pack.name === 'other').ref, HEAD);
      assert.equal(
        readFileSync(join(root, '.claude/skills/other/SKILL.md'), 'utf8'),
        'v2\n'
      );
    }
  });
}

test('removing a bundled nested upstream copy does not remove its parent skill', async t => {
  const { root, write } = fixture(t);
  write('docs/vendor/bundle/demo/upstream/SKILL.md', 'old embedded copy\n');
  const base = {
    'demo/SKILL.md': 'v1\n',
    'retired/SKILL.md': 'v1\n',
    'demo/upstream/SKILL.md': 'old embedded copy\n',
  };
  const receipt = await runFreshness({
    root,
    apply: true,
    only: 'bundle',
    now: new Date('2026-12-07T00:00:00Z'),
    resolveHead: () => HEAD,
    readTrees: () => ({
      [BASE]: tree(base),
      [HEAD]: tree({
        'demo/SKILL.md': 'v2\n',
        'retired/SKILL.md': 'v1\n',
      }),
    }),
  });
  assert.equal(receipt.ok, true);
  assert.equal(receipt.packs[0].status, 'bumped');
  assert.equal(
    readFileSync(join(root, 'docs/vendor/bundle/demo/SKILL.md'), 'utf8'),
    'v2\n'
  );
});

for (const obstruction of [
  'directory-to-file',
  'second-copy-directory',
  'second-copy-symlink',
  'unsafe-path',
]) {
  test(`a ${obstruction} conflict holds all resolver copies before writes while a clean pack advances`, async t => {
    const { root, write } = fixture(t);
    const manifestPath = join(root, 'scripts/skill-packs/packs.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const pack = manifest.packs[0];
    const before = {
      'demo/SKILL.md': 'v1\n',
      'retired/SKILL.md': 'v1\n',
      'demo/notes.md/item.md': 'old note\n',
    };
    const after = { ...before, 'demo/SKILL.md': 'v2\n' };
    write('docs/vendor/bundle/demo/notes.md/item.md', 'old note\n');
    pack.localPaths.push('docs/vendor/bundle-copy');
    for (const [path, data] of Object.entries(before))
      write(`docs/vendor/bundle-copy/${path}`, data);
    if (obstruction === 'directory-to-file') {
      delete after['demo/notes.md/item.md'];
      after['demo/notes.md'] = 'now a file\n';
    } else if (obstruction === 'second-copy-directory') {
      mkdirSync(join(root, 'docs/vendor/bundle-copy/demo/new.md'));
      after['demo/new.md'] = 'new note\n';
    } else if (obstruction === 'second-copy-symlink') {
      write('unrelated/untouched.md', 'leave alone\n');
      symlinkSync(
        join(root, 'unrelated'),
        join(root, 'docs/vendor/bundle-copy/demo/linked')
      );
      after['demo/linked/new.md'] = 'new note\n';
    } else after['demo/../escape.md'] = 'unsafe path\n';
    pack.computedHash = computeSkillFolderHash(join(root, pack.localPaths[0]));
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const receipt = await runFreshness({
      root,
      apply: true,
      now: new Date('2026-12-07T00:00:00Z'),
      resolveHead: () => HEAD,
      readCatalog: () =>
        new Map(
          ['demo', 'retired', 'other'].map(name => [`skills/${name}`, TREE])
        ),
      readTrees: (_source, _refs, path) =>
        path === 'skills'
          ? { [BASE]: tree(before), [HEAD]: tree(after) }
          : {
              [BASE]: tree({ 'SKILL.md': 'v1\n' }),
              [HEAD]: tree({ 'SKILL.md': 'v2\n' }),
            },
    });
    assert.equal(receipt.ok, false);
    assert.equal(receipt.packs[0].status, 'error');
    for (const dir of pack.localPaths) {
      for (const [path, content] of Object.entries(before))
        assert.equal(readFileSync(join(root, dir, path), 'utf8'), content);
    }
    assert.match(
      receipt.packs[0].detail,
      /unsafe|not a (regular file|directory)/
    );
    const saved = JSON.parse(readFileSync(manifestPath, 'utf8'));
    assert.equal(saved.packs[0].ref, BASE);
    assert.equal(saved.packs[0].computedHash, pack.computedHash);
    assert.equal(
      computeSkillFolderHash(join(root, pack.localPaths[0])),
      pack.computedHash
    );
    assert.equal(receipt.packs[1].status, 'bumped');
    assert.equal(saved.packs[1].ref, HEAD);
    assert.equal(
      readFileSync(join(root, '.claude/skills/other/SKILL.md'), 'utf8'),
      'v2\n'
    );
    if (obstruction === 'second-copy-symlink')
      assert.equal(
        readFileSync(join(root, 'unrelated/untouched.md'), 'utf8'),
        'leave alone\n'
      );
  });
}

test('a declared resolver alias to the same local pack remains eligible', async t => {
  const { root } = fixture(t);
  const manifestPath = join(root, 'scripts/skill-packs/packs.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  symlinkSync('bundle', join(root, 'docs/vendor/bundle-alias'));
  manifest.packs[0].localPaths.push('docs/vendor/bundle-alias');
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const receipt = await runFreshness({
    root,
    apply: true,
    only: 'bundle',
    now: new Date('2026-12-07T00:00:00Z'),
    resolveHead: () => HEAD,
    readTrees: () => ({
      [BASE]: tree({ 'demo/SKILL.md': 'v1\n', 'retired/SKILL.md': 'v1\n' }),
      [HEAD]: tree({ 'demo/SKILL.md': 'v2\n', 'retired/SKILL.md': 'v1\n' }),
    }),
  });
  assert.equal(receipt.ok, true);
  assert.equal(receipt.packs[0].status, 'bumped');
  assert.equal(
    readFileSync(join(root, 'docs/vendor/bundle-alias/demo/SKILL.md'), 'utf8'),
    'v2\n'
  );
});
