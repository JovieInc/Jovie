import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { computeSkillFolderHash } from '../skill-governance-guard.mjs';
import { assertReferenceContract } from './contract.mjs';
import {
  addReferenceFixture,
  writeFixture as write,
} from './contract-fixture.mjs';

const PACKS = 'scripts/skill-packs/packs.json';
const CATALOGS = 'scripts/skill-packs/catalogs.json';
const GUIDE = 'docs/agent-context/vercel-ecosystem.md';

function editJson(root, path, edit) {
  const value = JSON.parse(readFileSync(join(root, path), 'utf8'));
  edit(value);
  write(root, path, JSON.stringify(value));
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'jovie-reference-contract-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const lock = { ownedSkills: [], codexSkills: [], skills: {} };
  const packs = addReferenceFixture(root, lock);
  write(root, 'skills-lock.json', JSON.stringify(lock));
  return {
    root,
    packs,
    errors: () =>
      assertReferenceContract({
        root,
        computeSkillFolderHash,
        lock: JSON.parse(readFileSync(join(root, 'skills-lock.json'), 'utf8')),
      }),
    rehash: () =>
      editJson(root, PACKS, config => {
        for (const pack of config.packs)
          pack.computedHash = computeSkillFolderHash(
            join(root, pack.localPaths[0])
          );
      }),
  };
}

test('accepts pinned references and the approved Codex resolver aliases', t => {
  const f = fixture(t);
  for (const name of ['eve', 'vercel-ecosystem']) {
    rmSync(join(f.root, `.agents/skills/${name}`), { recursive: true });
    symlinkSync(
      `../../.claude/skills/${name}`,
      join(f.root, `.agents/skills/${name}`)
    );
  }
  assert.deepEqual(f.errors(), []);
});

test('missing or malformed manifests cannot disable the reference contract', t => {
  const f = fixture(t);
  rmSync(join(f.root, PACKS));
  write(f.root, CATALOGS, '{"version": 1, "catalogs": null}');
  const errors = f.errors().join('\n');
  assert.match(errors, /packs\.json: required file is missing/);
  assert.match(errors, /catalogs\.json: invalid manifest/);
  assert.match(errors, /exactly one required reference pack/);
});

test('reference sources, upstream paths and destinations cannot be swapped', t => {
  const f = fixture(t);
  editJson(f.root, PACKS, config => {
    config.packs[0].source = 'example/agent-skills';
    config.packs[1].upstreamPath = '';
    config.packs[2].localPaths = ['.claude/skills/next'];
  });
  const errors = f
    .errors()
    .filter(error => error.includes('reviewed reference mapping'));
  assert.equal(errors.length, 3);
});

test('mutable refs and missing content pins fail independently of valid local files', t => {
  const f = fixture(t);
  editJson(f.root, PACKS, config => {
    config.packs[0].ref = 'main';
    delete config.packs[1].computedHash;
  });
  const errors = f.errors().join('\n');
  assert.match(errors, /expected a 40-character immutable ref/);
  assert.match(errors, /expected a 64-character computedHash pin/);
});

test('modified reference bytes fail their reviewed content hash', t => {
  const f = fixture(t);
  write(
    f.root,
    `${f.packs[1].localPaths[0]}/example/SKILL.md`,
    'Changed instructions\n'
  );
  assert.match(
    f.errors().join('\n'),
    /vercel-platform-reference: computedHash does not match/
  );
});

test('scripts and executable Markdown remain forbidden after rehashing', t => {
  const f = fixture(t);
  const path = f.packs[1].localPaths[0];
  write(f.root, `${path}/example/install.mjs`, 'process.exit(0);\n');
  chmodSync(join(f.root, `${path}/example/SKILL.md`), 0o755);
  f.rehash();
  const errors = f.errors().join('\n');
  assert.match(errors, /install\.mjs: only non-executable Markdown/);
  assert.match(errors, /SKILL\.md: only non-executable Markdown/);
});

test('reference symlinks are rejected even when their target bytes are pinned', t => {
  const f = fixture(t);
  const path = `${f.packs[1].localPaths[0]}/example/linked.md`;
  symlinkSync('SKILL.md', join(f.root, path));
  f.rehash();
  assert.match(
    f.errors().join('\n'),
    /linked\.md: reference trees must not contain symlinks/
  );
});

test('reference content cannot hide in directories omitted by the shared hash', t => {
  const f = fixture(t);
  const path = `${f.packs[1].localPaths[0]}/example/node_modules/unpinned.md`;
  write(f.root, path, '# Unpinned instructions\n');
  assert.equal(
    computeSkillFolderHash(join(f.root, f.packs[1].localPaths[0])),
    f.packs[1].computedHash
  );
  assert.match(
    f.errors().join('\n'),
    /node_modules: reference trees must not contain.*hash-ignored directories/
  );
});

test('wildcards and catalog disagreements cannot widen the admitted directories', t => {
  const f = fixture(t);
  editJson(f.root, PACKS, config => {
    config.packs[0].scope.include = ['**/*.md'];
    config.packs[1].scope.include.push('unreviewed/**/*.md');
  });
  const errors = f.errors().join('\n');
  assert.match(errors, /invalid or duplicate reference scope/);
  assert.match(
    errors,
    /reference scope must exactly match managed catalog directories/
  );
});

test('rehashing cannot hide unadmitted directories or a missing managed entry', t => {
  const f = fixture(t);
  const path = f.packs[0].localPaths[0];
  write(f.root, `${path}/unreviewed/SKILL.md`, '# Unreviewed\n');
  rmSync(join(f.root, `${path}/example/SKILL.md`));
  f.rehash();
  const errors = f.errors().join('\n');
  assert.match(
    errors,
    /unreviewed: directory is outside the managed reference scope/
  );
  assert.match(
    errors,
    /example\/SKILL\.md: managed reference entry is missing/
  );
});

test('duplicate packs and other writers cannot claim a reference tree', t => {
  const f = fixture(t);
  editJson(f.root, PACKS, config => {
    config.packs.push({ ...config.packs[0] });
    config.packs.push({
      name: 'other-writer',
      localPaths: ['docs/vendor/./vercel/plugin/example'],
    });
  });
  const errors = f.errors().join('\n');
  assert.match(errors, /exactly one required reference pack/);
  assert.match(errors, /other-writer: another pack must not write/);
});

test('the reference root cannot acquire an unregistered sibling', t => {
  const f = fixture(t);
  write(f.root, 'docs/vendor/vercel/extra/SKILL.md', '# Extra\n');
  assert.match(f.errors().join('\n'), /extra: unregistered reference root/);
});

test('removing Eve from Codex or drifting its resolver copy is blocked', t => {
  const f = fixture(t);
  editJson(f.root, 'skills-lock.json', lock => {
    lock.codexSkills = ['vercel-ecosystem'];
  });
  write(
    f.root,
    '.agents/skills/eve/SKILL.md',
    '# Different Eve instructions\n'
  );
  const errors = f.errors().join('\n');
  assert.match(
    errors,
    /eve: required Codex resolver inventory entry is missing/
  );
  assert.match(
    errors,
    /eve: Claude and Codex resolver copies must be byte-identical/
  );
});

test('the owned router must remain installed and inventoried in both resolvers', t => {
  const f = fixture(t);
  editJson(f.root, 'skills-lock.json', lock => {
    lock.ownedSkills = [];
  });
  rmSync(join(f.root, '.agents/skills/vercel-ecosystem/SKILL.md'));
  const errors = f.errors().join('\n');
  assert.match(errors, /router must remain inventoried as Jovie-owned/);
  assert.match(
    errors,
    /\.agents\/skills\/vercel-ecosystem\/SKILL\.md: required file is missing/
  );
});

test('Jovie overlays must be reached before an imported procedure', t => {
  const f = fixture(t);
  const guide = readFileSync(join(f.root, GUIDE), 'utf8');
  write(
    f.root,
    GUIDE,
    guide.replace('## Jovie overrides', '## Removed') +
      '\n## Jovie overrides\nToo late.\n'
  );
  const router = `${f.packs[0].localPaths[0]}/example/SKILL.md\nRead ${GUIDE} after upstream.\n`;
  for (const resolver of ['.claude/skills', '.agents/skills'])
    write(f.root, `${resolver}/vercel-ecosystem/SKILL.md`, router);
  const errors = f.errors().join('\n');
  assert.match(
    errors,
    /route through the Jovie ecosystem guide before upstream/
  );
  assert.match(
    errors,
    /Jovie overrides must precede upstream reference routing/
  );
});

test('entry points and managed entries must retain their documentation routes', t => {
  const f = fixture(t);
  write(f.root, 'docs/agent-context/LIBRARY_DOCS.md', '# Unrouted docs\n');
  const guide = readFileSync(join(f.root, GUIDE), 'utf8').replaceAll(
    '`example`',
    'missing'
  );
  write(f.root, GUIDE, guide);
  const errors = f.errors().join('\n');
  assert.match(
    errors,
    /LIBRARY_DOCS\.md: must expose the Vercel ecosystem router/
  );
  assert.match(errors, /missing managed skill route example/);
});
