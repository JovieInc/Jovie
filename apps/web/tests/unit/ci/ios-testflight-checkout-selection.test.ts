import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  authorizeJob,
  authorizeStep,
  fixtureEnv,
  readOutputs,
  selectStep,
  tempRoot,
} from './fixtures/ios-testflight-activation';

describe('certified TestFlight checkout isolation', () => {
  const steps = authorizeJob.steps ?? [];
  const bootstrap = steps.find(
    step => step.name === 'Checkout the rate-limit hold'
  );
  const source = steps.find(
    step => step.name === 'Checkout exact authorized main'
  );
  const pin = steps.find(step => step.id === 'pin');
  const admitCheckout = steps.find(
    step => step.name === 'Checkout pinned release guard'
  );

  it('keeps transport sparse state out of the certified root checkout', () => {
    expect(bootstrap?.with).toMatchObject({
      ref: '${{ github.sha }}',
      path: '.testflight-bootstrap',
      'persist-credentials': false,
      'sparse-checkout': '.github/scripts/gh-api-hold.sh',
      'sparse-checkout-cone-mode': false,
    });
    expect(authorizeStep?.run).toContain(
      '$GITHUB_WORKSPACE/.testflight-bootstrap/.github/scripts/gh-api-hold.sh'
    );
    expect(String(admitCheckout?.with?.['sparse-checkout'])).toContain(
      '.github/scripts/testflight-release-lease.mjs'
    );
    expect(String(admitCheckout?.with?.['sparse-checkout'])).toContain(
      '.github/scripts/gh-api-hold.sh'
    );
    expect(pin?.env?.GH_API_HOLD_BUDGET_SECONDS).toBe('480');
    expect(source?.with?.ref).toBe(
      '${{ steps.authorize.outputs.release_sha }}'
    );
    expect(source?.with?.path).toBeUndefined();
    expect(source?.with?.['sparse-checkout']).toBeUndefined();
    expect(steps.indexOf(bootstrap!)).toBeLessThan(
      steps.indexOf(authorizeStep!)
    );
    expect(steps.indexOf(authorizeStep!)).toBeLessThan(steps.indexOf(source!));
  });

  function runPin(fastfile: string | null) {
    const root = tempRoot('jovie-testflight-pin-checkout-');
    const guardDirectory = join(root, '.testflight-tools/.github/scripts');
    mkdirSync(guardDirectory, { recursive: true });
    const probe = join(root, 'guard-called');
    writeFileSync(
      join(guardDirectory, 'testflight-release-lease.mjs'),
      "import {writeFileSync} from 'node:fs'; writeFileSync(process.env.GUARD_PROBE, process.argv[2]);"
    );
    if (fastfile !== null) {
      mkdirSync(join(root, 'fastlane'));
      writeFileSync(join(root, 'fastlane/Fastfile'), fastfile);
    }
    const output = join(root, 'output');
    writeFileSync(output, '');
    // The probe isolates caller choreography; the real guard CLI's authority,
    // expiry and replay checks remain covered by its own execution suite.
    const result = spawnSync('bash', ['-c', String(pin?.run)], {
      cwd: root,
      encoding: 'utf8',
      env: { ...fixtureEnv(), GITHUB_OUTPUT: output, GUARD_PROBE: probe },
    });
    return { ...result, probe, outputs: readOutputs(output) };
  }

  it('rejects an incomplete checkout before it can look like an old certified source', () => {
    const result = runPin(null);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('checkout is missing fastlane/Fastfile');
    expect(() => readFileSync(result.probe)).toThrow();
    expect(result.outputs.lease).toBeUndefined();
  });

  it('still stands down a complete legacy source without the final guard', () => {
    const result = runPin('# legacy Fastfile');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('predates the bounded upload guard');
    expect(() => readFileSync(result.probe)).toThrow();
    expect(result.outputs.lease).toBeUndefined();
  });

  it('invokes the lease guard when the complete certified source contains it', () => {
    const result = runPin('TESTFLIGHT_GUARD_PATH');
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(result.probe, 'utf8')).toBe('admit');
  });
});

describe('iOS TestFlight release selection', () => {
  function gitRepo() {
    const root = tempRoot('jovie-testflight-select-');
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', root, ...args], {
        encoding: 'utf8',
        env: fixtureEnv(),
      }).trim();
    git('init', '-q');
    git('config', 'user.email', 'select@example.test');
    git('config', 'user.name', 'select');
    const commit = (path: string) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), `${path}\n`);
      git('add', '.');
      git('commit', '-qm', path);
      return git('rev-parse', 'HEAD');
    };
    return { root, commit };
  }
  // A stub node stands in for the api-client gh CLI so selection stays
  // hermetic: STUB_KNOWN is the matching marker count, STUB_FAIL fails it.
  function runSelect(cwd: string, env: Record<string, string>) {
    const output = join(cwd, '.select-output');
    const calls = join(cwd, '.gh-calls');
    const bin = join(cwd, '.stub-bin');
    writeFileSync(output, '');
    writeFileSync(calls, '');
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      join(bin, 'node'),
      '#!/usr/bin/env bash\nprintf "%s\\n" "$*" | head -n 1 >> "$STUB_CALLS"\n[ -z "${STUB_FAIL:-}" ] || exit 1\nprintf "%s\\n" "${STUB_KNOWN:-0}"\n',
      { mode: 0o755 }
    );
    const stdout = execFileSync('bash', ['-c', String(selectStep?.run)], {
      cwd,
      encoding: 'utf8',
      env: {
        ...fixtureEnv(),
        PATH: `${bin}:${process.env.PATH}`,
        STUB_CALLS: calls,
        GITHUB_OUTPUT: output,
        REPOSITORY: 'JovieInc/Jovie',
        AUTHORIZED: 'true',
        ALREADY_RELEASED: 'false',
        MANUAL: 'false',
        BASELINE_SHA: '',
        ...env,
      },
      stdio: 'pipe',
    });
    return {
      stdout,
      outputs: readOutputs(output),
      ghCalls: readFileSync(calls, 'utf8').split('\n').filter(Boolean),
    };
  }
  function select(cwd: string, env: Record<string, string>) {
    return runSelect(cwd, env).outputs.should_release;
  }

  it('releases only verified generations with iOS release changes', () => {
    const { root, commit } = gitRepo();
    const baseline = commit('apps/ios/App.swift');
    const docsOnly = commit('docs/readme.md');
    expect(
      select(root, { RELEASE_SHA: docsOnly, BASELINE_SHA: baseline })
    ).toBe('false');
    const iosChange = commit('fastlane/Fastfile');
    expect(
      select(root, { RELEASE_SHA: iosChange, BASELINE_SHA: baseline })
    ).toBe('true');
    expect(select(root, { RELEASE_SHA: iosChange, AUTHORIZED: 'false' })).toBe(
      'false'
    );
    expect(
      select(root, { RELEASE_SHA: iosChange, ALREADY_RELEASED: 'true' })
    ).toBe('false');
    expect(select(root, { RELEASE_SHA: docsOnly, MANUAL: 'true' })).toBe(
      'true'
    );
    expect(select(root, { RELEASE_SHA: docsOnly })).toBe('true');
  });

  it('catches up an intermediate iOS change when the latest pending generation changes only docs', () => {
    const { root, commit } = gitRepo();
    const uploaded = commit('apps/ios/App.swift');
    const intermediate = commit('apps/ios/Next.swift');
    const latestPending = commit('docs/latest-pending.md');
    expect(
      select(root, { RELEASE_SHA: latestPending, BASELINE_SHA: uploaded })
    ).toBe('true');
    expect(
      select(root, { RELEASE_SHA: latestPending, BASELINE_SHA: intermediate })
    ).toBe('false');
  });

  it('skips automatic passes whose exact iOS inputs already failed the regression', () => {
    const { root, commit } = gitRepo();
    const baseline = commit('apps/ios/App.swift');
    const failed = commit('apps/ios/Broken.swift');
    const docsAfterFailure = commit('docs/after.md');
    const env = { BASELINE_SHA: baseline, STUB_KNOWN: '1' };

    const skipped = runSelect(root, { ...env, RELEASE_SHA: docsAfterFailure });
    expect(skipped.outputs.should_release).toBe('false');
    expect(skipped.stdout).toContain('already failed the full regression');
    const digest = skipped.outputs.input_digest;
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(skipped.ghCalls).toHaveLength(1);
    expect(skipped.ghCalls[0]).toContain(
      'packages/api-client/cli.ts gh --priority deploy -- api'
    );
    expect(skipped.ghCalls[0]).toContain(
      `actions/artifacts?name=testflight-regression-failed-${digest}`
    );
    expect(
      runSelect(root, { ...env, RELEASE_SHA: failed }).outputs.input_digest
    ).toBe(digest);

    const fixed = commit('apps/ios/Fix.swift');
    const retry = runSelect(root, {
      ...env,
      RELEASE_SHA: fixed,
      STUB_KNOWN: '0',
    });
    expect(retry.outputs.input_digest).not.toBe(digest);
    expect(retry.outputs.should_release).toBe('true');
  });

  it('builds when the marker lookup fails and never consults it on dispatch', () => {
    const { root, commit } = gitRepo();
    const baseline = commit('apps/ios/App.swift');
    const release = commit('apps/ios/Next.swift');
    expect(
      select(root, {
        BASELINE_SHA: baseline,
        RELEASE_SHA: release,
        STUB_FAIL: '1',
      })
    ).toBe('true');
    const manual = runSelect(root, {
      RELEASE_SHA: release,
      MANUAL: 'true',
      STUB_KNOWN: '1',
    });
    expect(manual.outputs.should_release).toBe('true');
    expect(manual.outputs.input_digest).toMatch(/^[0-9a-f]{64}$/);
    expect(manual.ghCalls).toEqual([]);
    expect(select(root, { RELEASE_SHA: release, STUB_KNOWN: '1' })).toBe(
      'false'
    );
  });

  it('refuses a baseline that is not an ancestor of the release', () => {
    const { root, commit } = gitRepo();
    const base = commit('apps/ios/A.swift');
    const release = commit('apps/ios/B.swift');
    expect(() =>
      select(root, { RELEASE_SHA: base, BASELINE_SHA: release })
    ).toThrow();
  });
});
