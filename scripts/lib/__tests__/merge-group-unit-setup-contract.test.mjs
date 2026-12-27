import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readCiWorkflowShellSource } from './ci-workflow-shell-source.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const CI_WORKFLOW = readCiWorkflowShellSource(
  resolve(REPO_ROOT, '.github/workflows/ci.yml')
);
const SCM_PREPARE = resolve(
  REPO_ROOT,
  '.github/scripts/ci/fetch-merge-group-scm-base.sh'
);

function getJobBlock(workflow, jobKey) {
  const lines = workflow.split('\n');
  const start = lines.findIndex(line => line === `  ${jobKey}:`);
  expect(start, `Missing workflow job: ${jobKey}`).toBeGreaterThanOrEqual(0);
  const block = [];
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index];
    if (index > start && /^  [a-zA-Z0-9_-]+:/.test(line)) break;
    block.push(line);
  }
  return block.join('\n');
}

function getStepBlock(jobBlock, stepName) {
  const lines = jobBlock.split('\n');
  const stepStart = lines.findIndex(
    line => line === `      - name: ${stepName}`
  );
  expect(
    stepStart,
    `Missing workflow step: ${stepName}`
  ).toBeGreaterThanOrEqual(0);
  const stepEnd = lines.findIndex(
    (line, index) => index > stepStart && /^      - /.test(line)
  );
  return lines
    .slice(stepStart, stepEnd === -1 ? lines.length : stepEnd)
    .join('\n');
}

describe('merge-group unit shard setup', () => {
  it('uses the pinned full-tree checkout only on hosted merge groups, without changing the test matrix', () => {
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    const hosted = getStepBlock(units, 'Checkout hosted merge-group inputs');
    const stock = getStepBlock(units, 'Checkout with actions/checkout');
    const scm = getStepBlock(units, 'Fetch merge-group turbo SCM base');
    expect(hosted).toContain(
      "if: github.event_name == 'merge_group' && runner.environment == 'github-hosted'"
    );
    expect(hosted).toContain(
      'uses: JovieInc/ci/actions/merge-group-checkout@b129d651068aae6289c539b261dcf1d034067b7f'
    );
    expect(hosted).toContain('ref: ${{ github.sha }}');
    expect(hosted).toContain('head: ${{ github.event.merge_group.head_sha }}');
    expect(hosted).toContain('base: ${{ github.event.merge_group.base_sha }}');
    expect(hosted).toContain("fetch-main: 'true'");
    expect(hosted).toContain("depth: '0'");
    expect(hosted).toContain("budget-seconds: '180'");
    expect(hosted).not.toMatch(/sparse:|continue-on-error:/);
    expect(stock).toContain(
      "if: github.event_name != 'merge_group' || runner.environment != 'github-hosted'"
    );
    expect(stock).toMatch(/uses: actions\/checkout@[a-f0-9]{40}/);
    expect(scm).toContain("if: github.event_name == 'merge_group'");
    expect(scm).toContain(
      "SCM_BASE_LOCAL_ONLY: ${{ runner.environment == 'github-hosted' }}"
    );
    expect(scm).toContain(
      "GH_TOKEN: ${{ runner.environment != 'github-hosted' && github.token || '' }}"
    );
    expect(units.indexOf(hosted)).toBeLessThan(units.indexOf(scm));
    expect(units).toContain('name: Unit Tests (${{ matrix.shard }})');
    expect(units).toContain('timeout-minutes: 40');
    const matrix = units.match(/^ {8}shard: \[(.+)\]$/m)?.[1] ?? '';
    expect([...matrix.matchAll(/'([^']+)'/g)].map(match => match[1])).toEqual([
      ...Array.from({ length: 14 }, (_, index) => `${index + 1}/14`),
      'packages/ui',
    ]);
  });

  it('resets checkout headers before adding the single SCM fetch header', () => {
    const fetch = getStepBlock(
      getJobBlock(CI_WORKFLOW, 'ci-unit-tests'),
      'Fetch merge-group turbo SCM base'
    );
    expect(fetch).toContain(
      '-c http.https://github.com/.extraheader= -c "http.https://github.com/.extraheader=$AUTH_HEADER"'
    );
  });

  it('keeps shallow stock checkout without Playwright warm or browser download', () => {
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    expect(units).toContain(
      "fetch-depth: ${{ (github.event_name == 'merge_group' || matrix.shard == 'packages/ui') && 1 || 0 }}"
    );
    expect(units).not.toMatch(
      /fetch-depth: \$\{\{ matrix\.shard == 'packages\/ui' && 1 \|\| 0 \}\}/
    );
    expect(units).toContain('- name: Fetch merge-group turbo SCM base');
    const mergeGroupFetch = getStepBlock(
      units,
      'Fetch merge-group turbo SCM base'
    );
    expect(mergeGroupFetch).toContain(
      'MERGE_GROUP_BASE: ${{ github.event.merge_group.base_sha }}'
    );
    expect(mergeGroupFetch).toContain(
      'git cat-file -e "${MERGE_GROUP_BASE}^{commit}"'
    );
    const playwright = getStepBlock(units, 'Setup Playwright warm path');
    expect(playwright).toContain("matrix.shard != 'packages/ui'");
    expect(playwright).toContain("github.event_name != 'merge_group'");
    const setup = getStepBlock(units, 'Setup Node.js and pnpm');
    expect(setup).toContain(
      "skip_browser_download: ${{ github.event_name == 'merge_group' && 'true' || 'false' }}"
    );
    expect(setup).toContain(
      "prefer_prepared_workspace: ${{ github.event_name == 'merge_group' && 'true' || 'false' }}"
    );
  });
});

function inScmFixture(exercise) {
  const root = mkdtempSync(join(tmpdir(), 'unit-scm-'));
  try {
    const upstream = join(root, 'upstream');
    const work = join(root, 'checkout');
    const bin = join(root, 'bin');
    const calls = join(root, 'calls');
    const env = {
      PATH: process.env.PATH,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_NO_LAZY_FETCH: '1',
    };
    const git = (cwd, args, input) =>
      execFileSync('git', args, { cwd, env, input, encoding: 'utf8' }).trim();
    const commit = (name, parent) => {
      writeFileSync(join(upstream, name), `${name}\n`);
      git(upstream, ['add', name]);
      const tree = git(upstream, ['write-tree']);
      const identity = 'Fixture <fixture@example.test> 1700000000 +0000';
      return git(
        upstream,
        ['hash-object', '-w', '-t', 'commit', '--stdin'],
        `tree ${tree}\n${parent ? `parent ${parent}\n` : ''}author ${identity}\ncommitter ${identity}\n\n${name}\n`
      );
    };
    mkdirSync(upstream);
    mkdirSync(work);
    mkdirSync(bin);
    git(upstream, ['init', '-q', '-b', 'main']);
    git(upstream, ['config', 'uploadpack.allowFilter', 'true']);
    const main = commit('main.txt');
    git(upstream, ['update-ref', 'refs/heads/main', main]);
    const base = commit('prior-queue-entry.txt', main);
    const head = commit('candidate.txt', base);
    const unrelated = commit('unrelated.txt');
    git(upstream, ['update-ref', 'refs/heads/queue', head]);
    git(upstream, ['update-ref', 'refs/heads/unrelated', unrelated]);
    git(work, ['init', '-q']);
    git(work, ['remote', 'add', 'origin', pathToFileURL(upstream).href]);
    git(work, ['fetch', '-q', '--depth=1', 'origin', head]);
    git(work, ['checkout', '-q', '--detach', head]);
    writeFileSync(calls, '');
    writeFileSync(
      join(bin, 'git'),
      `#!/usr/bin/env bash
args=("$@")
while [[ "$#" -gt 0 && "$1" != fetch ]]; do shift; done
if [[ "\${1:-}" == fetch ]]; then
  printf '%s\\n' "$*" >> "$FIXTURE_CALLS"
  if [[ "$FIXTURE_FAILURE" == always ]] ||
     [[ "$FIXTURE_FAILURE" == once && "$(wc -l < "$FIXTURE_CALLS")" == 1 ]]; then
    echo "fatal: SSL connection timeout" >&2
    exit 128
  fi
fi
exec "$FIXTURE_GIT" "\${args[@]}"
`,
      { mode: 0o755 }
    );
    writeFileSync(join(bin, 'sleep'), '#!/usr/bin/env bash\nexit 0\n', {
      mode: 0o755,
    });
    const prepare = (failure, overrides = {}) =>
      spawnSync('bash', [SCM_PREPARE], {
        cwd: work,
        encoding: 'utf8',
        env: {
          ...env,
          PATH: `${bin}:${env.PATH}`,
          FIXTURE_GIT: execFileSync('bash', ['-c', 'command -v git'], {
            env,
            encoding: 'utf8',
          }).trim(),
          FIXTURE_CALLS: calls,
          FIXTURE_FAILURE: failure,
          BASE_BRANCH: 'main',
          EXPECTED_HEAD: head,
          MERGE_GROUP_BASE: base,
          GH_TOKEN: 'fixture-only',
          ...overrides,
        },
      });
    exercise({
      work,
      git,
      main,
      base,
      head,
      unrelated,
      prepare,
      fetches: () =>
        readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean),
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('unit shard SCM transport', () => {
  it('verifies the hosted checkout from local objects and never tries to repair a wrong pair or missing history', () => {
    inScmFixture(({ work, git, base, head, unrelated, prepare, fetches }) => {
      const localOnly = { SCM_BASE_LOCAL_ONLY: 'true', GH_TOKEN: '' };
      const shallow = prepare('always', localOnly);
      expect(shallow.status).not.toBe(0);
      expect(shallow.stderr).toContain('refusing to run affected unit tests');
      git(work, [
        'fetch',
        '-q',
        '--unshallow',
        'origin',
        head,
        base,
        unrelated,
      ]);
      const exact = prepare('always', localOnly);
      expect(exact.status, exact.stderr).toBe(0);
      expect(exact.stdout).toContain(
        `Reusing exact base ${base} for head ${head}`
      );
      expect(
        prepare('always', { ...localOnly, EXPECTED_HEAD: base }).status
      ).not.toBe(0);
      const wrongBase = prepare('always', {
        ...localOnly,
        MERGE_GROUP_BASE: unrelated,
      });
      expect(wrongBase.status).not.toBe(0);
      expect(wrongBase.stderr).toContain('not an ancestor');
      expect(fetches()).toEqual([]);
    });
  });

  it('recovers an exact speculative base after a transient timeout and reuses it without a second successful fetch', () => {
    inScmFixture(({ work, git, main, base, head, prepare, fetches }) => {
      expect(git(work, ['rev-parse', '--is-shallow-repository'])).toBe('true');
      const result = prepare('once');
      expect(result.status, result.stderr).toBe(0);
      expect(result.stderr).toContain('SSL connection timeout');
      expect(fetches()).toHaveLength(2);
      for (const fetch of fetches()) {
        expect(fetch).toContain('--unshallow');
        expect(fetch).toContain('--filter=blob:none');
        expect(fetch).toContain(`${head} ${base}`);
      }
      expect(git(work, ['rev-parse', 'HEAD', 'origin/main'])).toBe(
        `${head}\n${main}`
      );
      expect(git(work, ['diff', '--name-only', `${base}...${head}`])).toBe(
        'candidate.txt'
      );
      const reused = prepare('always');
      expect(reused.status, reused.stderr).toBe(0);
      expect(fetches()).toHaveLength(2);
    });
  });

  it('fails closed on a persistent outage without falling back to a different base', () => {
    inScmFixture(({ work, git, head, prepare, fetches }) => {
      const result = prepare('always');
      expect(result.status, result.stderr).toBe(128);
      expect(result.stderr).toContain('refusing to run affected unit tests');
      expect(fetches()).toHaveLength(4);
      expect(git(work, ['rev-parse', 'HEAD'])).toBe(head);
      expect(git(work, ['rev-parse', '--is-shallow-repository'])).toBe('true');
    });
  });

  it('rejects a mismatched candidate before transport and an unrelated base after transport', () => {
    inScmFixture(({ base, unrelated, prepare, fetches }) => {
      expect(prepare('always', { EXPECTED_HEAD: base }).status).not.toBe(0);
      expect(fetches()).toHaveLength(0);
      const result = prepare('never', { MERGE_GROUP_BASE: unrelated });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('not an ancestor');
      expect(fetches()).toHaveLength(1);
    });
  });
});
