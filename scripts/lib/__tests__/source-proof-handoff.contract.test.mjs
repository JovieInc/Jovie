import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { sourceValidationWorkflow } from './source-proof-reuse.test-support.mjs';

const { unit } = sourceValidationWorkflow().jobs;

test('unit rows never ask the API for the proof source-base looked up', () => {
  // Rows compare the live base themselves and never ask the API again.
  const handoff = unit.steps.find(step => step.id === 'reuse');
  assert.equal(
    handoff.env.PROOF_REUSE,
    '${{ needs.source-base.outputs.reuse }}'
  );
  assert.equal(handoff.env.GH_TOKEN, undefined);
  assert.doesNotMatch(handoff.run, /\bgh\b|api-client|curl/);
});

test('a unit row reuses the handed-over proof only while main still matches it', t => {
  const dir = mkdtempSync(join(tmpdir(), 'unit-handoff-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = join(dir, 'origin');
  const git = (...args) =>
    execFileSync('git', args, {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      },
    }).trim();
  git('init', '-q', '-b', 'main', origin);
  const commit = () => {
    git(
      '-C',
      origin,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'fixture'
    );
    return git('-C', origin, 'rev-parse', 'HEAD');
  };
  const proven = commit();
  const step = unit.steps.find(entry => entry.id === 'reuse');
  const decide = (env = {}) => {
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const result = spawnSync('bash', ['-c', step.run], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_OUTPUT: output,
        BASE_REF: 'main',
        PROOF_REUSE: 'true',
        PROOF_RUN: '400',
        SOURCE_REPOSITORY_URL: origin,
        SOURCE_REUSE_BASE_SHA: proven,
        ...env,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, 'utf8').split('\n')[0];
  };
  assert.equal(decide(), 'reuse=true');
  for (const env of [
    { PROOF_REUSE: 'false' },
    { PROOF_REUSE: '' },
    { PROOF_RUN: '' },
    { SOURCE_REUSE_BASE_SHA: '' },
    { SOURCE_REPOSITORY_URL: join(dir, 'missing') },
    { BASE_REF: 'missing' },
  ])
    assert.equal(decide(env), 'reuse=false', JSON.stringify(env));
  commit();
  assert.equal(decide(), 'reuse=false', 'main advanced');
});
