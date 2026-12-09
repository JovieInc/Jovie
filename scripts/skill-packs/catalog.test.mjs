import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { spawnSync } from '../lib/child-process.mjs';
import { compareCatalog, validateCatalogManifest } from './catalog.mjs';
import { runFreshness, summarize } from './freshness.mjs';
import { scanUpstreamDelta } from './risk.mjs';
import { parseSkillCatalog, readUpstreamTrees } from './trees.mjs';

const BASE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const OLD_TREE = '1'.repeat(40);
const NEW_TREE = '2'.repeat(40);
const pack = {
  name: 'demo',
  source: 'example/skills',
  upstreamPath: 'skills/demo',
  ref: BASE,
  localPaths: ['.claude/skills/demo', '.agents/skills/demo'],
};
const managed = {
  path: 'skills/demo',
  tree: OLD_TREE,
  disposition: 'managed',
  pack: 'demo',
  reason: 'Managed engineering guidance.',
};
const catalog = {
  source: 'example/skills',
  root: 'skills',
  ref: BASE,
  skills: [managed],
};
const now = new Date('2026-12-07T00:00:00Z');

const file = (text, mode = '100644') => ({ mode, data: Buffer.from(text) });

test('script additions and changed executable bodies need review even without risky keywords', () => {
  const before = new Map([
    ['scripts/run', file('#!/usr/bin/env node\nrunOld();\n', '100755')],
  ]);
  const after = new Map([
    ['scripts/run', file('#!/usr/bin/env node\nrunNew();\n', '100755')],
    ['scripts/collect.mjs', file('export function collect() {}\n')],
    ['readme.md', file('Updated documentation.\n')],
  ]);
  assert.deepEqual(
    scanUpstreamDelta(before, after)
      .map(hit => `${hit.file}:${hit.rule}`)
      .sort(),
    ['scripts/collect.mjs:script-change', 'scripts/run:executable-change']
  );
});

test('token printing and mutable handbook fetch instructions need review', () => {
  const risks = scanUpstreamDelta(
    new Map(),
    new Map([
      [
        'SKILL.md',
        file(
          'printenv VERCEL_TOKEN\ncurl https://raw.githubusercontent.com/vercel-labs/writing-guidelines/main/command.md\n'
        ),
      ],
    ])
  );
  assert.deepEqual(risks.map(hit => hit.rule).sort(), [
    'mutable-instructions',
    'token-print',
  ]);
});

test('changed existing scripts are held but unchanged scripts remain eligible', () => {
  const before = new Map([['scripts/tool.mjs', file('old();\n')]]);
  assert.deepEqual(scanUpstreamDelta(before, before), []);
  const after = new Map([['scripts/tool.mjs', file('updated();\n')]]);
  assert.deepEqual(scanUpstreamDelta(before, after), [
    { file: 'scripts/tool.mjs', rule: 'script-change' },
  ]);
});

test('new, removed, renamed and changed uninstalled skills become exact review candidates', () => {
  const configured = {
    ...catalog,
    skills: [
      managed,
      {
        path: 'skills/old-name',
        tree: OLD_TREE,
        disposition: 'reference',
        reason: 'Prior name.',
      },
      {
        path: 'skills/token',
        tree: OLD_TREE,
        disposition: 'excluded',
        reason: 'Token handling.',
      },
    ],
  };
  const record = compareCatalog(
    configured,
    new Map([
      ['skills/demo', NEW_TREE],
      ['skills/new-name', NEW_TREE],
      ['skills/token', NEW_TREE],
    ])
  );
  assert.equal(record.status, 'review');
  assert.equal(record.managedChanges, 1);
  assert.equal(record.totalChanges, 3);
  assert.deepEqual(
    record.changes.map(row => [row.path, row.status]),
    [
      ['skills/new-name', 'new'],
      ['skills/old-name', 'removed'],
      ['skills/token', 'changed'],
    ]
  );
  assert.equal(record.changes[2].previousTree, OLD_TREE);
  assert.equal(record.changes[2].tree, NEW_TREE);
});

test('stable trees do not require review for unrelated repository commits', () => {
  const record = compareCatalog(catalog, new Map([['skills/demo', OLD_TREE]]));
  assert.equal(record.status, 'fresh');
  assert.equal(record.totalChanges, 0);
});

test('removed managed skills still need review and unreadable catalogs never pass', () => {
  const renamed = compareCatalog(
    catalog,
    new Map([['skills/renamed', OLD_TREE]])
  );
  assert.deepEqual(
    renamed.changes.map(row => row.status),
    ['removed', 'new']
  );
  assert.throws(
    () => compareCatalog(catalog, new Map()),
    /empty or unreadable/
  );
  assert.throws(
    () => compareCatalog(catalog, new Map([['../outside', OLD_TREE]])),
    /invalid upstream/
  );
  assert.throws(
    () => compareCatalog(catalog, new Map([['skills/demo', 'main']])),
    /invalid upstream/
  );
});

test('catalog summaries bound noisy upstream output without pretending every change is printed', () => {
  const entries = new Map([['skills/demo', OLD_TREE]]);
  for (let n = 0; n < 102; n += 1) entries.set(`skills/new-${n}`, NEW_TREE);
  const record = compareCatalog(catalog, entries);
  assert.equal(record.totalChanges, 102);
  assert.equal(record.changes.length, 100);
  assert.equal(record.truncated, true);
  const summary = summarize({
    packs: [],
    catalogs: [{ source: catalog.source, head: HEAD, ...record }],
  });
  assert.match(summary, /2 more changes/);
  assert.match(summary, /bbbbbbbbbbbb/);
});

test('catalog admission validates immutable refs, duplicate paths and real pack ownership', () => {
  const manifest = { version: 1, catalogs: [catalog] };
  validateCatalogManifest(manifest, [pack]);
  const invalid = [
    { ...manifest, version: 2 },
    { ...manifest, catalogs: [] },
    { ...manifest, catalogs: [catalog, catalog] },
    {
      ...manifest,
      catalogs: [{ ...catalog, source: 'https://untrusted.invalid/skills' }],
    },
    { ...manifest, catalogs: [{ ...catalog, root: '../skills' }] },
    { ...manifest, catalogs: [{ ...catalog, ref: 'main' }] },
    { ...manifest, catalogs: [{ ...catalog, skills: [] }] },
    { ...manifest, catalogs: [{ ...catalog, skills: [managed, managed] }] },
    {
      ...manifest,
      catalogs: [{ ...catalog, skills: [{ ...managed, tree: 'HEAD' }] }],
    },
    {
      ...manifest,
      catalogs: [
        { ...catalog, skills: [{ ...managed, pack: 'not-installed' }] },
      ],
    },
    {
      ...manifest,
      catalogs: [
        { ...catalog, skills: [{ ...managed, path: 'skills/../outside' }] },
      ],
    },
  ];
  for (const fixture of invalid)
    assert.throws(() => validateCatalogManifest(fixture, [pack]));
});

test('aggregate reference packs admit only explicitly scoped reviewed skill directories', () => {
  const referencePack = {
    ...pack,
    upstreamPath: 'skills',
    scope: { include: ['demo/**/*.md'] },
  };
  validateCatalogManifest({ version: 1, catalogs: [catalog] }, [referencePack]);
  for (const scope of [
    undefined,
    { include: ['**/*.md'] },
    { include: ['demo/**/*.md', 'unreviewed/**/*.md'] },
    { include: ['demo/references/*.md'] },
  ]) {
    assert.throws(() =>
      validateCatalogManifest({ version: 1, catalogs: [catalog] }, [
        { ...referencePack, scope },
      ])
    );
  }
});

test('catalog parsing uses complete directory tree hashes, recognizes nested skills and rejects symlink entrypoints', () => {
  const rows = [
    `040000 tree ${BASE}\tskills`,
    `040000 tree ${OLD_TREE}\tskills/demo`,
    `100644 blob ${HEAD}\tskills/demo/SKILL.md`,
    `100644 blob ${HEAD}\tskills/demo/references.md`,
  ];
  assert.deepEqual(
    parseSkillCatalog(rows.join('\0'), 'skills'),
    new Map([['skills/demo', OLD_TREE]])
  );
  assert.throws(
    () => parseSkillCatalog(rows.slice(2).join('\0'), 'skills'),
    /missing skill directory/
  );
  assert.throws(
    () =>
      parseSkillCatalog(
        rows.join('\0').replace('100644 blob', '120000 blob'),
        'skills'
      ),
    /regular file/
  );
  assert.throws(
    () => parseSkillCatalog('invalid-row', 'skills'),
    /invalid git tree/
  );
});

test('discovery counts outermost skills and keeps skills beneath non-skill grouping directories', () => {
  const directories = [
    'skills/outer',
    'skills/outer/upstream',
    'skills/group/nested',
    'skills/outer-sibling',
  ];
  const rows = directories.flatMap(path => [
    `040000 tree ${OLD_TREE}\t${path}`,
    `100644 blob ${HEAD}\t${path}/SKILL.md`,
  ]);
  const result = parseSkillCatalog(rows.join('\0'), 'skills');
  assert.deepEqual(
    [...result.keys()],
    ['skills/group/nested', 'skills/outer', 'skills/outer-sibling']
  );
  assert.equal(result.get('skills/outer'), OLD_TREE);
});

/** @param {import('node:test').TestContext} t @param {unknown} [catalogValue] */
function fixtureRoot(t, catalogValue = { version: 1, catalogs: [catalog] }) {
  const root = mkdtempSync(join(tmpdir(), 'skill-catalog-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts/skill-packs'), { recursive: true });
  writeFileSync(
    join(root, 'scripts/skill-packs/packs.json'),
    JSON.stringify({ version: 1, packs: [pack] })
  );
  writeFileSync(
    join(root, 'scripts/skill-packs/catalogs.json'),
    JSON.stringify(catalogValue)
  );
  for (const dir of pack.localPaths) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, 'SKILL.md'), 'v1\n');
  }
  return root;
}

test('an unknown skill enters repair intake while an admitted clean update is applied without installing it', async t => {
  const root = fixtureRoot(t);
  const inventoryBefore = readFileSync(
    join(root, 'scripts/skill-packs/catalogs.json'),
    'utf8'
  );
  let headReads = 0;
  const receipt = await runFreshness({
    root,
    apply: true,
    now,
    resolveHead: () => {
      headReads += 1;
      return HEAD;
    },
    readCatalog: () =>
      new Map([
        ['skills/demo', NEW_TREE],
        ['skills/unknown', NEW_TREE],
      ]),
    readTrees: () => ({
      [BASE]: new Map([['SKILL.md', file('v1\n')]]),
      [HEAD]: new Map([['SKILL.md', file('v2\n')]]),
    }),
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.changed, true);
  assert.equal(receipt.packs[0].status, 'bumped');
  assert.equal(receipt.catalogs[0].status, 'review');
  assert.equal(receipt.catalogs[0].head, HEAD);
  assert.equal(headReads, 1);
  assert.equal(
    readFileSync(join(root, pack.localPaths[0], 'SKILL.md'), 'utf8'),
    'v2\n'
  );
  assert.equal(existsSync(join(root, '.claude/skills/unknown')), false);
  assert.equal(
    readFileSync(join(root, 'scripts/skill-packs/catalogs.json'), 'utf8'),
    inventoryBefore
  );
  assert.match(summarize(receipt), /new: skills\/unknown/);
});

test('failed upstream catalog reads preserve every local copy and report an actionable error', async t => {
  const root = fixtureRoot(t);
  const receipt = await runFreshness({
    root,
    apply: true,
    now,
    resolveHead: () => HEAD,
    readCatalog: () => {
      throw new Error('simulated upstream read failure');
    },
    readTrees: () => {
      throw new Error('must not read a blocked pack');
    },
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.changed, false);
  assert.equal(receipt.catalogs[0].status, 'error');
  assert.match(
    receipt.packs[0].detail,
    /catalog unavailable: simulated upstream read failure/
  );
  for (const dir of pack.localPaths)
    assert.equal(readFileSync(join(root, dir, 'SKILL.md'), 'utf8'), 'v1\n');
});

test('invalid catalog registration fails before any upstream read or local write', async t => {
  const root = fixtureRoot(t, { version: 1, catalogs: [] });
  const receipt = await runFreshness({
    root,
    apply: true,
    now,
    resolveHead: () => {
      throw new Error('must not read upstream');
    },
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.catalogs[0].status, 'error');
  assert.match(receipt.packs[0].detail, /non-empty catalogs/);
});

test('a scoped pack invocation does not read or alter unrelated catalog state', async t => {
  const root = fixtureRoot(t, { version: 'unrelated-invalid' });
  const receipt = await runFreshness({
    root,
    only: 'demo',
    now,
    resolveHead: () => BASE,
    readCatalog: () => {
      throw new Error('must not read catalogs for --only');
    },
  });
  assert.equal(receipt.ok, true);
  assert.deepEqual(receipt.catalogs, []);
});

test('resolver drift is an error even when upstream HEAD equals the recorded pin', async t => {
  const root = fixtureRoot(t);
  writeFileSync(join(root, pack.localPaths[1], 'SKILL.md'), 'drifted\n');
  const receipt = await runFreshness({
    root,
    only: 'demo',
    now,
    resolveHead: () => BASE,
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.packs[0].status, 'error');
  assert.match(receipt.packs[0].detail, /differs from/);
});

test('cached Git commits read scoped binary-safe blobs without another remote fetch', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'skill-tree-local-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const repo = join(scratch, 'example__skills');
  mkdirSync(join(repo, 'skills/demo'), { recursive: true });
  const content = Buffer.from('---\nname: demo\n---\nUnicode: café 🎵\n');
  writeFileSync(join(repo, 'skills/demo/SKILL.md'), content);
  writeFileSync(
    join(repo, 'outside.md'),
    'Do not read this outside the scope.'
  );
  const git = args => {
    const result = spawnSync('git', ['-C', repo, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2026-12-07T00:00:00Z',
        GIT_COMMITTER_DATE: '2026-12-07T00:00:00Z',
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git(['init', '-q']);
  git(['add', '.']);
  git([
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'fixture',
  ]);
  const ref = git(['rev-parse', 'HEAD']);
  // No origin exists: this only succeeds when the cached commit is reused.
  const trees = readUpstreamTrees(
    'example/skills',
    [ref, ref],
    'skills/demo',
    scratch
  );
  assert.deepEqual([...trees[ref].keys()], ['SKILL.md']);
  assert.deepEqual(trees[ref].get('SKILL.md').data, content);
});
