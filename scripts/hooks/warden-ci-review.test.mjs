// ci-lane: script-contract-node group=warden-ci-review
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { budgetCheck, report, reviewRange } from './warden-ci-review.mjs';
import { structuredResult } from './warden-review-fixture.mjs';

const script = resolve(import.meta.dirname, 'warden-ci-review.mjs');
const temporary = [];
afterEach(() => {
  for (const dir of temporary.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
const scratch = prefix => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(dir);
  return dir;
};

function repo() {
  const dir = scratch('jovie-warden-ci-repo-');
  const git = (...args) => {
    const out = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    return out.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'fixture');
  const commit = name => {
    writeFileSync(join(dir, name), `${name}\n`);
    git('add', name);
    git('commit', '-q', '-m', name);
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, commit };
}

// An unsigned JWT-shaped test value; only its exp claim is read.
const fakeOidc = exp =>
  `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(
    JSON.stringify({ exp })
  ).toString('base64url')}.test-not-real`;

describe('warden CI review range', () => {
  it('reviews only the commits a push added', () => {
    const { dir, commit } = repo();
    const before = commit('a.ts');
    const after = commit('b.ts');
    assert.deepEqual(reviewRange(dir, before, after), {
      base: before,
      head: after,
      from: 'push',
    });
  });

  it('uses the fork point from main for a new branch', () => {
    const { dir, git, commit } = repo();
    const fork = commit('a.ts');
    git('update-ref', 'refs/remotes/origin/main', fork);
    git('checkout', '-q', '-b', 'claude/x');
    const after = commit('b.ts');
    assert.deepEqual(reviewRange(dir, '0'.repeat(40), after), {
      base: fork,
      head: after,
      from: 'main',
    });
  });

  it('falls back to the head commit after a force push it cannot place', () => {
    const { dir, commit } = repo();
    const parent = commit('a.ts');
    const after = commit('b.ts');
    assert.deepEqual(reviewRange(dir, 'f'.repeat(40), after), {
      base: parent,
      head: after,
      from: 'parent',
    });
  });
  it('skips a push that only merges main in', () => {
    const { dir, git, commit } = repo();
    const base = commit('a.ts');
    git('checkout', '-q', '-b', 'claude/x');
    const before = commit('b.ts');
    git('checkout', '-q', 'main');
    const mainHead = commit('c.ts');
    git('update-ref', 'refs/remotes/origin/main', mainHead);
    git('checkout', '-q', 'claude/x');
    git('merge', '-q', '--no-edit', 'main');
    const after = git('rev-parse', 'HEAD');
    assert.equal(reviewRange(dir, before, after), null);
    const own = commit('d.ts');
    assert.deepEqual(reviewRange(dir, before, own), {
      base: mainHead === base ? base : git('merge-base', 'origin/main', own),
      head: own,
      from: 'main',
    });
  });
});

describe('warden CI review budget', () => {
  function range(files) {
    const { dir, commit, git } = repo();
    const base = commit('seed.txt');
    for (const [name, lines] of files) {
      writeFileSync(join(dir, name), `${'x\n'.repeat(lines)}`);
      git('add', name);
    }
    git('commit', '-q', '-m', 'change');
    return { dir, range: { base, head: git('rev-parse', 'HEAD') } };
  }
  const env = extra => ({ WARDEN_CI_RUNS_TODAY: '3', ...extra });

  it('reviews a small code diff', () => {
    const { dir, range: r } = range([['app.ts', 5]]);
    assert.equal(budgetCheck(dir, r, env()).review, true);
  });
  it('leaves docs-only diffs to the free triage', () => {
    const { dir, range: r } = range([['notes.md', 5]]);
    assert.match(budgetCheck(dir, r, env()).reason, /^free triage/);
  });
  it('skips an oversized diff but not its generated files', () => {
    const big = range([['app.ts', 401]]);
    assert.match(
      budgetCheck(big.dir, big.range, env()).reason,
      /401 changed lines/
    );
    const gen = range([
      ['app.ts', 5],
      ['topology.gen.yml', 900],
    ]);
    assert.equal(budgetCheck(gen.dir, gen.range, env()).review, true);
  });
  it('stops at the daily ceiling and when the count is unknown', () => {
    const { dir, range: r } = range([['app.ts', 5]]);
    assert.match(
      budgetCheck(dir, r, env({ WARDEN_CI_RUNS_TODAY: '26' })).reason,
      /25-run ceiling/
    );
    assert.match(
      budgetCheck(dir, r, env({ WARDEN_CI_RUNS_TODAY: '' })).reason,
      /could not be read/
    );
  });
});

describe('warden CI review report', () => {
  it('annotates each finding on its line and names the model', () => {
    const out = report({
      range: { base: 'a'.repeat(40), head: 'b'.repeat(40), from: 'push' },
      reviewModel: 'vercel-ai-gateway/zai/glm-5.3-flash',
      proof: { findingCount: 1, complete: true, runtimeReportedCostUsd: 0.004 },
      findings: [
        {
          severity: 'high',
          title: 'Unchecked input',
          description: 'line one\nline two',
          location: { path: 'app.ts', startLine: 3 },
        },
      ],
    });
    assert.match(out.summary, /glm-5\.3-flash/);
    assert.match(out.summary, /\| high \| `app\.ts:3` \| Unchecked input \|/);
    assert.equal(
      out.annotations[0],
      '::warning file=app.ts,line=3,title=Warden high - Unchecked input::line one line two'
    );
  });

  it('reports an unavailable review loudly', () => {
    const out = report({ problem: 'no Token Pass credential' });
    assert.match(out.summary, /Review unavailable: no Token Pass credential/);
    assert.match(
      out.annotations[0],
      /^::error title=Warden review unavailable::/
    );
  });
});

describe('warden CI review run', () => {
  function setup(tokenFile) {
    const { dir, commit } = repo();
    writeFileSync(
      join(dir, 'warden.toml'),
      '[defaults.agent]\nmodel = "vercel-ai-gateway/zai/glm-5.3-flash"\n' +
        '[[skills]]\nname = "security-review"\n[[skills]]\nname = "code-review"\n'
    );
    const before = commit('a.ts');
    const after = commit('b.ts');
    const bin = join(scratch('jovie-warden-ci-bin-'), 'bin');
    mkdirSync(bin);
    const argsFile = join(bin, 'args');
    const result = structuredResult({
      findings: [
        {
          id: 'f1',
          title: 'Unchecked input',
          description: 'Validate it.',
          severity: 'high',
          location: { path: 'b.ts', startLine: 1 },
        },
      ],
    });
    writeFileSync(
      join(bin, 'warden'),
      `#!/bin/sh\nprintf '%s\\n' "$@" > "${argsFile}"\nprintf '%s\\n' "$AI_GATEWAY_API_KEY" >> "${argsFile}"\ncat <<'JSONL'\n${result}\nJSONL\nexit 1\n`
    );
    chmodSync(join(bin, 'warden'), 0o755);
    const summary = join(bin, 'summary.md');
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: scratch('jovie-warden-ci-home-'),
      RUNNER_TEMP: scratch('jovie-warden-ci-tmp-'),
      GITHUB_STEP_SUMMARY: summary,
      WARDEN_CI_BEFORE: before,
      WARDEN_CI_AFTER: after,
      WARDEN_VERCEL_ENV_FILE: tokenFile ?? join(bin, 'missing.env'),
      WARDEN_AI_GATEWAY_API_KEY: '',
      VERCEL_OIDC_TOKEN: '',
      WARDEN_CI_RUNS_TODAY: '1',
    };
    return { dir, env, argsFile, summary, before, after };
  }

  it('runs the range on the OIDC token and always exits 0', () => {
    const tokenFile = join(scratch('jovie-warden-ci-oidc-'), 'oidc.env');
    const token = fakeOidc(Math.floor(Date.now() / 1000) + 3600);
    writeFileSync(tokenFile, `VERCEL_OIDC_TOKEN="${token}"\n`);
    const { dir, env, argsFile, summary, before, after } = setup(tokenFile);
    const run = spawnSync('node', [script], {
      cwd: dir,
      env,
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    const args = readFileSync(argsFile, 'utf8').trim().split('\n');
    assert.deepEqual(args, [
      `${before}..${after}`,
      '--config-path',
      join(dir, 'warden.toml'),
      '--json',
      token,
    ]);
    assert.match(run.stdout, /::warning file=b\.ts,line=1,/);
    assert.doesNotMatch(run.stdout, new RegExp(token.replace(/\./g, '\\.')));
    assert.match(readFileSync(summary, 'utf8'), /Findings:\*\* 1/);
  });

  it('says why when there is no credential, and still exits 0', () => {
    const { dir, env, summary } = setup();
    const run = spawnSync('node', [script], {
      cwd: dir,
      env,
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(
      run.stdout,
      /::error title=Warden review unavailable::no Token Pass credential/
    );
    assert.match(readFileSync(summary, 'utf8'), /Review unavailable/);
  });
});
