import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  addedLines,
  buildConfig,
  materialize,
  privateRulesPath,
} from './privacy-lint.mjs';

const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));

function repo() {
  const dir = tmp('privacy-lint-repo-');
  const git = (...a) =>
    execFileSync(
      'git',
      ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...a],
      { cwd: dir }
    );
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.md'), 'one\ntwo\nthree\n');
  fs.writeFileSync(path.join(dir, 'gone.md'), 'old\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  fs.writeFileSync(path.join(dir, 'a.md'), 'one\nTWO\nthree\nfour\n');
  fs.rmSync(path.join(dir, 'gone.md'));
  fs.writeFileSync(path.join(dir, 'home.pen'), '');
  git('add', '-A');
  git('commit', '-qm', 'head');
  return {
    dir,
    base: execFileSync('git', ['rev-parse', 'HEAD~1'], {
      cwd: dir,
      encoding: 'utf8',
    }).trim(),
  };
}

test('only added lines count, at their own line numbers; deletions never do', () => {
  const { dir, base } = repo();
  const added = addedLines(base, 'HEAD', dir);
  assert.deepEqual(added.get('a.md'), [
    [2, 'TWO'],
    [4, 'four'],
  ]);
  assert.equal(added.has('gone.md'), false);
  assert.deepEqual(
    added.get('home.pen'),
    [],
    'a new empty or binary file still reaches the path rules'
  );

  const out = tmp('privacy-lint-out-');
  materialize(added, out);
  assert.equal(
    fs.readFileSync(path.join(out, 'a.md'), 'utf8'),
    '\nTWO\n\nfour'
  );
  assert.equal(fs.readFileSync(path.join(out, 'home.pen'), 'utf8'), '\n');
});

test('materialize never writes outside its directory', () => {
  const out = tmp('privacy-lint-out-');
  materialize(new Map([['../escape.md', [[1, 'x']]]]), out);
  assert.equal(fs.existsSync(path.join(out, '..', 'escape.md')), false);
});

test('private rules are appended only when the Ops folder provides them', () => {
  const out = tmp('privacy-lint-cfg-');
  assert.equal(privateRulesPath(''), '');
  const pub = buildConfig(out, '');
  assert.equal(pub.private, false);
  assert.match(fs.readFileSync(pub.file, 'utf8'), /id = "design-source-file"/);

  const priv = tmp('privacy-lint-private-');
  fs.mkdirSync(path.join(priv, 'privacy'));
  fs.writeFileSync(
    path.join(priv, 'privacy', 'betterleaks.private.toml'),
    "[[rules]]\nid = \"private-term\"\nregex = '''zzz'''\n"
  );
  const both = buildConfig(out, priv);
  assert.equal(both.private, true);
  const text = fs.readFileSync(both.file, 'utf8');
  assert.ok(text.indexOf('design-source-file') < text.indexOf('private-term'));
});

test('public rules ship no word list and no inclusive-language pack', () => {
  const rules = fs
    .readFileSync(new URL('./betterleaks.toml', import.meta.url), 'utf8')
    .split('\n')
    .filter(l => !l.trimStart().startsWith('#'))
    .join('\n');
  assert.doesNotMatch(rules, /useDefault|whitelist|blacklist|master|slave/i);
  assert.doesNotMatch(rules, /id = "offensive/);
});

test('cleaned public files stay free of chat provenance', () => {
  const rules = fs.readFileSync(
    new URL('./betterleaks.toml', import.meta.url),
    'utf8'
  );
  const files = [
    'apps/web/data/homepageEditorialCopy.ts',
    'apps/web/data/marketing/copy.ts',
    'apps/web/lib/dsp-coverage/distributor-stores.json',
    'docs/evaluations/marketing-copy-peer-shadow.jsonl',
    'scripts/invariants/ui-escape-holdout.test.mjs',
  ];
  const contents = files.map(file => ({
    file,
    text: fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'),
  }));
  const findings = [];
  for (const id of ['chat-session-id', 'chat-upload-id', 'chat-capture-key']) {
    const rule = rules
      .split('[[rules]]')
      .find(block => block.includes(`id = "${id}"\n`));
    const pattern = rule?.match(/^regex = '''(.+)'''$/m)?.[1];
    assert.ok(pattern, `Missing pattern for ${id}`);
    const matcher = new RegExp(pattern);
    for (const { file, text } of contents) {
      if (matcher.test(text)) findings.push({ file, rule: id });
    }
  }
  assert.deepEqual(findings, []);
});
