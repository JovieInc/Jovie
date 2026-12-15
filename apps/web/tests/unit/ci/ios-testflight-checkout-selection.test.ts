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
  function select(cwd: string, env: Record<string, string>) {
    const output = join(cwd, '.select-output');
    writeFileSync(output, '');
    execFileSync('bash', ['-c', String(selectStep?.run)], {
      cwd,
      env: {
        ...fixtureEnv(),
        GITHUB_OUTPUT: output,
        AUTHORIZED: 'true',
        ALREADY_RELEASED: 'false',
        MANUAL: 'false',
        BASELINE_SHA: '',
        ...env,
      },
      stdio: 'pipe',
    });
    return readOutputs(output).should_release;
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

  it('refuses a baseline that is not an ancestor of the release', () => {
    const { root, commit } = gitRepo();
    const base = commit('apps/ios/A.swift');
    const release = commit('apps/ios/B.swift');
    expect(() =>
      select(root, { RELEASE_SHA: base, BASELINE_SHA: release })
    ).toThrow();
  });
});
