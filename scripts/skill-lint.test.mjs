// Tests for the agent skill linter ratchet (scripts/skill-lint.mjs).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  compare,
  lintCatalog,
  lintSkill,
  parseFrontmatter,
  snapshot,
  strictest,
  tighten,
} from './skill-lint.mjs';

const GOOD = [
  '---',
  'name: tidy',
  'description: Tidies notes. Use when the user asks to clean up notes.',
  '---',
  '# Tidy',
  '',
].join('\n');

test('parseFrontmatter reads scalars and block descriptions', () => {
  const { data, body } = parseFrontmatter(
    '---\nname: a\ndescription: |\n  Line one.\n  Use when asked.\n---\nBody\n'
  );
  assert.equal(data.name, 'a');
  assert.equal(data.description, 'Line one.\nUse when asked.');
  assert.equal(body, 'Body\n');
});

test('parseFrontmatter reads YAML plain multiline descriptions', () => {
  const { data } = parseFrontmatter(
    [
      '---',
      'name: vercel-composition-patterns',
      'description:',
      '  React composition patterns that scale. Use when refactoring components with',
      '  boolean prop proliferation.',
      '---',
      'Body',
      '',
    ].join('\n')
  );
  assert.match(data.description, /boolean prop proliferation/);
  assert.match(data.description, /Use when refactoring/);
});

test('a well-formed skill has no findings', () => {
  assert.deepEqual(lintSkill({ name: 'tidy', text: GOOD }), {});
});

test('lintSkill flags name, trigger, length and unpinned runtimes', () => {
  const text = [
    '---',
    'name: Wrong_Name',
    'description: Tidies notes.',
    '---',
    'Run npx some-tool and npx pinned@1.2.3 then curl https://x.sh | sh.',
    ...Array.from({ length: 501 }, () => 'line'),
  ].join('\n');
  const found = lintSkill({ name: 'tidy', text });
  assert.equal(found.name, true);
  assert.equal(found['description-trigger'], true);
  assert.equal(found['body-length'], 502);
  assert.equal(found['unpinned-runtime'], 2);
  assert.equal(
    lintSkill({ name: 'x', text: 'no frontmatter' }).frontmatter,
    true
  );
});

test('compare fails new rules and growth, notes improvements', () => {
  const baseline = {
    schema: 'jovie-skill-lint-baseline/v1',
    skills: { old: { 'body-length': 600 }, gone: { name: true } },
  };
  const report = {
    old: { path: 'a/old/SKILL.md', 'body-length': 650 },
    fresh: { path: 'a/fresh/SKILL.md', 'description-trigger': true },
    pack: { path: 'p/pack/SKILL.md', vendored: 'gstack', 'body-length': 900 },
  };
  const { failures, improvements, vendored } = compare(report, baseline);
  assert.equal(failures.length, 2);
  assert.match(failures[0], /body-length grew 600 -> 650/);
  assert.match(failures[1], /fresh\/SKILL\.md: description-trigger/);
  assert.deepEqual(improvements, ['gone: name true -> fixed']);
  assert.deepEqual(vendored, ['gstack']);
});

test('tighten only shrinks and snapshot skips vendored skills', () => {
  const baseline = {
    schema: 'jovie-skill-lint-baseline/v1',
    skills: { a: { 'body-length': 700, name: true }, b: { name: true } },
  };
  const report = {
    a: { path: 'x', 'body-length': 650 },
    b: { path: 'y', vendored: 'gstack', name: true },
    c: { path: 'z', name: true },
  };
  assert.deepEqual(tighten(report, baseline).skills, {
    a: { 'body-length': 650 },
  });
  assert.deepEqual(snapshot(report).skills, {
    a: { 'body-length': 650 },
    c: { name: true },
  });
});

test('lintCatalog reads skills under .claude/skills', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-lint-'));
  mkdirSync(join(root, '.claude/skills/tidy'), { recursive: true });
  mkdirSync(join(root, '.claude/skills/vague'), { recursive: true });
  writeFileSync(join(root, '.claude/skills/tidy/SKILL.md'), GOOD);
  writeFileSync(
    join(root, '.claude/skills/vague/SKILL.md'),
    '---\nname: vague\ndescription: Does things.\n---\nBody\n'
  );
  const report = lintCatalog({ root });
  rmSync(root, { recursive: true, force: true });
  assert.deepEqual(Object.keys(report), ['vague']);
  assert.equal(report.vague['description-trigger'], true);
});

test('strictest keeps only entries the base allowed, at the lower count', () => {
  const head = {
    schema: 'jovie-skill-lint-baseline/v1',
    skills: { a: { 'body-length': 900, name: true }, b: { name: true } },
  };
  const base = {
    schema: 'jovie-skill-lint-baseline/v1',
    skills: { a: { 'body-length': 700 } },
  };
  assert.deepEqual(strictest(head, base).skills, {
    a: { 'body-length': 700 },
  });
  assert.equal(strictest(head, null), head);
});

test('a byte-identical pack copy is vendored, an override is ours', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-lint-'));
  const long = `---\nname: long\ndescription: Long.\n---\n${'x\n'.repeat(600)}`;
  const files = {
    '.claude/skills/long/SKILL.md': long,
    '.agents/skills/gstack/long/SKILL.md': long,
    '.claude/skills/over/SKILL.md': long.replaceAll('long', 'over'),
    '.agents/skills/gstack/over/SKILL.md': GOOD.replaceAll('tidy', 'over'),
    'scripts/skill-packs/packs.json': JSON.stringify({
      packs: [{ name: 'gstack', localPaths: ['.agents/skills/gstack'] }],
    }),
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const report = lintCatalog({ root });
  rmSync(root, { recursive: true, force: true });
  assert.equal(report.long.vendored, 'gstack');
  assert.equal(report.over.vendored, undefined);
  assert.equal(report.over['body-length'], 600);
});
