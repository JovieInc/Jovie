import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { computeSkillFolderHash } from '../skill-governance-guard.mjs';
import {
  addReferenceFixture,
  writeFixture,
} from '../skill-packs/contract-fixture.mjs';
import {
  compare,
  deadRefs,
  main,
  referencesIn,
  scan,
} from './dead-doc-paths.mjs';

const repo = files => {
  const root = mkdtempSync(join(tmpdir(), 'dead-doc-paths-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  return root;
};

test('references: links and backticked paths, minus urls, anchors, globs, placeholders', () => {
  assert.deepEqual(
    referencesIn(
      'See [a](./a.md#x), [web](https://x.dev/a.md), [top](#h), `lib/b.ts`, `src/*.ts`, `MyComponent/x.tsx`, `node_modules/next/AGENTS.md`.'
    ).map(r => r.target),
    ['./a.md', 'lib/b.ts']
  );
});

test('deliberate red: a doc naming a missing path is dead; app-relative and doc-relative paths resolve', () => {
  const root = repo({
    'docs/guide.md':
      '[ok](../apps/web/lib/a.ts) `lib/a.ts` `apps/web/lib/a.ts` [gone](./old.md) `lib/removed.ts`',
    'apps/web/lib/a.ts': '',
  });
  assert.deepEqual(deadRefs(root, 'docs/guide.md', 'x'), []);
  assert.deepEqual(scan(root), { 'docs/guide.md': 2 });
});

test('ratchet: growth fails, staying or shrinking passes', () => {
  assert.deepEqual(compare({ 'a.md': 2 }, { 'a.md': 2 }), []);
  assert.deepEqual(compare({ 'a.md': 1 }, { 'a.md': 2 }), []);
  assert.deepEqual(compare({ 'a.md': 3, 'b.md': 1 }, { 'a.md': 2 }), [
    { file: 'a.md', now: 3, allowed: 2 },
    { file: 'b.md', now: 1, allowed: 0 },
  ]);
});

test('main exits 1 when a doc gains a dead path, 0 after --write', () => {
  const root = repo({ 'docs/x.md': '`lib/missing.ts`', 'base.json': '{}' });
  const baselinePath = join(root, 'base.json');
  const silence = stream => {
    const write = stream.write;
    stream.write = () => true;
    return () => (stream.write = write);
  };
  const restoreErr = silence(process.stderr);
  const restoreOut = silence(process.stdout);
  try {
    assert.equal(main([], { root, baselinePath }), 1);
    assert.equal(main(['--write'], { root, baselinePath }), 0);
    assert.equal(main([], { root, baselinePath }), 0);
  } finally {
    restoreErr();
    restoreOut();
  }
});

function referenceRepo(t) {
  const root = repo({});
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const lock = { ownedSkills: [], codexSkills: [], skills: {} };
  const packs = addReferenceFixture(root, lock);
  writeFixture(root, 'skills-lock.json', JSON.stringify(lock));
  for (const pack of packs) {
    const path = pack.localPaths[0];
    writeFixture(root, `${path}/example/SKILL.md`, '`lib/upstream-only.ts`\n');
    pack.computedHash = computeSkillFolderHash(join(root, path));
  }
  writeFixture(
    root,
    'scripts/skill-packs/packs.json',
    JSON.stringify({ version: 1, packs })
  );
  execFileSync('git', ['add', '.'], { cwd: root });
  return { root, packs };
}

test('only the three fully verified upstream reference roots are exempt', t => {
  const { root, packs } = referenceRepo(t);
  // The source-relative example is dead locally and would fail without the
  // provenance-aware exemption; ordinary vendor docs stay in the ratchet.
  assert.deepEqual(
    deadRefs(
      root,
      `${packs[0].localPaths[0]}/example/SKILL.md`,
      '`lib/upstream-only.ts`'
    ),
    ['lib/upstream-only.ts']
  );
  writeFixture(root, 'docs/vendor/other/guide.md', '`lib/vendor-missing.ts`\n');
  execFileSync('git', ['add', '.'], { cwd: root });
  assert.deepEqual(scan(root), { 'docs/vendor/other/guide.md': 1 });
});

test('the Jovie router and guide remain checked when upstream references qualify', t => {
  const { root } = referenceRepo(t);
  for (const resolver of ['.claude/skills', '.agents/skills']) {
    const path = `${resolver}/vercel-ecosystem/SKILL.md`;
    writeFixture(
      root,
      path,
      `${readFileSync(join(root, path), 'utf8')}\n\`lib/router-missing.ts\`\n`
    );
  }
  const guide = 'docs/agent-context/vercel-ecosystem.md';
  writeFixture(
    root,
    guide,
    `${readFileSync(join(root, guide), 'utf8')}\n[missing](./missing-jovie-guide.md)\n`
  );
  execFileSync('git', ['add', '.'], { cwd: root });
  assert.deepEqual(scan(root), {
    '.claude/skills/vercel-ecosystem/SKILL.md': 1,
    [guide]: 1,
  });
});

test('unverified upstream docs never gain an exemption', async t => {
  /**
   * Mutable fixture inputs deliberately include invalid refs and sources.
   * @type {[string, (fixture: {root: string, packs: {
   *   source: string, ref: string, computedHash?: string, localPaths: string[]
   * }[]}) => void][]}
   */
  const cases = [
    [
      'mutable ref',
      ({ packs }) => {
        packs[0].ref = 'main';
      },
    ],
    [
      'missing hash',
      ({ packs }) => {
        delete packs[0].computedHash;
      },
    ],
    [
      'source swap',
      ({ packs }) => {
        packs[0].source = 'example/unreviewed';
      },
    ],
    [
      'changed bytes',
      ({ root, packs }) => {
        writeFixture(
          root,
          `${packs[0].localPaths[0]}/example/SKILL.md`,
          '`lib/modified-upstream.ts`\n'
        );
      },
    ],
    [
      'unadmitted directory',
      ({ root, packs }) => {
        writeFixture(
          root,
          `${packs[0].localPaths[0]}/unadmitted/SKILL.md`,
          '`lib/unadmitted.ts`\n'
        );
        packs[0].computedHash = computeSkillFolderHash(
          join(root, packs[0].localPaths[0])
        );
      },
    ],
    [
      'unregistered root',
      ({ root }) => {
        writeFixture(
          root,
          'docs/vendor/vercel/unregistered/SKILL.md',
          '`lib/unregistered.ts`\n'
        );
      },
    ],
  ];
  for (const [name, mutate] of cases) {
    await t.test(name, t => {
      const fixture = referenceRepo(t);
      mutate(fixture);
      writeFixture(
        fixture.root,
        'scripts/skill-packs/packs.json',
        JSON.stringify({ version: 1, packs: fixture.packs })
      );
      execFileSync('git', ['add', '.'], { cwd: fixture.root });
      const counts = scan(fixture.root);
      for (const pack of fixture.packs)
        assert.equal(counts[`${pack.localPaths[0]}/example/SKILL.md`], 1);
      if (name === 'unadmitted directory')
        assert.equal(
          counts[`${fixture.packs[0].localPaths[0]}/unadmitted/SKILL.md`],
          1
        );
      if (name === 'unregistered root')
        assert.equal(counts['docs/vendor/vercel/unregistered/SKILL.md'], 1);
    });
  }
});

test('missing or malformed provenance configuration leaves reference docs scanned', async t => {
  for (const path of [
    'skills-lock.json',
    'scripts/skill-packs/packs.json',
    'scripts/skill-packs/catalogs.json',
  ]) {
    await t.test(path, t => {
      const { root, packs } = referenceRepo(t);
      rmSync(join(root, path));
      const counts = scan(root);
      assert.equal(counts[`${packs[0].localPaths[0]}/example/SKILL.md`], 1);
      writeFixture(root, path, 'not JSON');
      assert.equal(scan(root)[`${packs[0].localPaths[0]}/example/SKILL.md`], 1);
    });
  }
});
