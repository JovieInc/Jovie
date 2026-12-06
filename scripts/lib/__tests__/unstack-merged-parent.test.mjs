// ci-lane: script-contract-vitest
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  afterRebase,
  changePrAfterRebase,
  cleanupUnstackFixtureCases,
  cleanupUnstackFixtureSeeds,
  fixture,
  git,
  remoteLog,
  repoRoot,
  run,
  script,
} from './unstack-merged-parent-fixture.mjs';

const workflow = readFileSync(
  resolve(repoRoot, '.github/workflows/unstack-merged-parent.yml'),
  'utf8'
);

afterEach(() => cleanupUnstackFixtureCases());
afterAll(() => cleanupUnstackFixtureSeeds());

describe('unstack-merged-parent.sh', () => {
  it('rebases only the child commits onto main, retargets, and restacks the chain', () => {
    const fx = fixture();
    const result = run(fx);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(remoteLog(fx, 'main..child')).toEqual(['C1']);
    expect(remoteLog(fx, 'child..grandchild')).toEqual(['G1']);
    expect(git(fx.remote, 'merge-base', '--is-ancestor', 'main', 'child')).toBe(
      ''
    );
    const calls = readFileSync(join(fx.dir, 'calls.log'), 'utf8');
    expect(calls).toContain('pr edit 11 -R JovieInc/Jovie --base main');
    expect(calls).not.toContain('pr edit 12');
    expect(calls).not.toMatch(/merge .*--auto|pr close|pr ready/);
    for (const number of [11, 12]) {
      expect(
        calls.split('\n').filter(line => line.startsWith(`pr view ${number} `))
      ).toHaveLength(2);
      expect(
        calls
          .split('\n')
          .filter(line => line.includes(`/issues/${number}/comments?`))
      ).toHaveLength(2);
    }
  });

  it('leaves the stack alone when the parent closed without merging', () => {
    const fx = fixture({ parentMerged: false });
    const result = run(fx);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('has no merged parent PR');
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
  });

  it('preserves children when the parent merged into a feature branch', () => {
    const fx = fixture({ parentBase: 'feature' });
    const result = run(fx);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
    expect(git(fx.remote, 'rev-parse', 'grandchild')).toBe(fx.grandSha);
    expect(readFileSync(join(fx.dir, 'calls.log'), 'utf8')).not.toContain(
      'pr edit'
    );
  });

  it('aborts on conflict without rewriting the branch', () => {
    const fx = fixture({ childConflicts: true });
    const result = run(fx);
    expect(result.status).toBe(0);
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
    const calls = readFileSync(join(fx.dir, 'calls.log'), 'utf8');
    expect(calls).not.toContain('pr edit');
  });

  it.each(['fix', 'gate', 'adopt'])(
    'leaves an exact-head %s claim with its incumbent writer',
    kind => {
      const fx = fixture({ activeClaim: kind });
      const result = run(fx);
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
      expect(git(fx.remote, 'rev-parse', 'grandchild')).toBe(fx.grandSha);
      expect(readFileSync(join(fx.dir, 'calls.log'), 'utf8')).not.toContain(
        'pr edit'
      );
    }
  );

  it.each(['hold', 'gated', 'incident', 'queue-deferred'])(
    'preserves %s applied after rebase but before publication',
    label => {
      const fx = fixture();
      changePrAfterRebase(fx, `.["11"].labels = [{"name":"${label}"}]`);
      const result = run(fx);
      expect(result.status, result.stdout + result.stderr).toBe(0);
      const live = JSON.parse(readFileSync(join(fx.dir, 'prs.json'), 'utf8'));
      expect(live[11].labels).toEqual([{ name: label }]);
      expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
      expect(git(fx.remote, 'rev-parse', 'grandchild')).toBe(fx.grandSha);
      expect(readFileSync(join(fx.dir, 'calls.log'), 'utf8')).not.toContain(
        'pr edit'
      );
    }
  );

  it('refuses a new exact-head claim acquired during the local rebase', () => {
    const fx = fixture();
    const body = `🤖 lane claim kind=fix sha=${fx.childSha} host=gem at=${new Date().toISOString()}`;
    changePrAfterRebase(
      fx,
      `.["11"].comments = [{"body":${JSON.stringify(body)}}]`
    );
    const result = run(fx);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
    expect(git(fx.remote, 'rev-parse', 'grandchild')).toBe(fx.grandSha);
  });

  it('does not treat another head or expired canonical claim as current custody', () => {
    const fx = fixture();
    const path = join(fx.dir, 'prs.json');
    const prs = JSON.parse(readFileSync(path, 'utf8'));
    prs[11].comments = [
      {
        body: `🤖 lane claim kind=fix sha=${'0'.repeat(40)} host=gem at=${new Date().toISOString()}`,
      },
      {
        body: `🤖 lane claim kind=fix sha=${fx.childSha} host=gem at=2000-01-01T00:00:00Z`,
      },
    ];
    writeFileSync(path, JSON.stringify(prs));
    const result = run(fx);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(remoteLog(fx, 'main..child')).toEqual(['C1']);
    expect(remoteLog(fx, 'child..grandchild')).toEqual(['G1']);
  });

  it('uses trusted committed policy after checking out child policy overrides', () => {
    const fx = fixture({ policyCheckout: true });
    changePrAfterRebase(fx, '.["11"].labels = [{"name":"hold"}]');
    const result = run(fx);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
    expect(() => readFileSync(join(fx.dir, 'child-policy-executed'))).toThrow(
      /ENOENT/
    );
    expect(
      readFileSync(join(fx.work, 'scripts/lanes/pr_events.py'), 'utf8')
    ).toContain('child policy executed');
  });

  it.each([false, true])(
    'uses the trusted comment helper after child checkout (conflict=%s)',
    childConflicts => {
      const fx = fixture({
        policyCheckout: true,
        commentOverride: true,
        childConflicts,
      });
      const result = run(fx);
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(() =>
        readFileSync(join(fx.dir, 'child-comment-executed'))
      ).toThrow(/ENOENT/);
      expect(readFileSync(join(fx.dir, 'calls.log'), 'utf8')).toContain(
        'pr comment 11 --body'
      );
      expect(git(fx.remote, 'rev-parse', 'child') === fx.childSha).toBe(
        childConflicts
      );
    }
  );

  it.each([1, 75])(
    'refuses unreadable or deferred claim evidence (exit %s)',
    code => {
      const fx = fixture();
      writeFileSync(join(fx.dir, 'claim-fault'), String(code));
      const result = run(fx);
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
      expect(git(fx.remote, 'rev-parse', 'grandchild')).toBe(fx.grandSha);
      expect(readFileSync(join(fx.dir, 'calls.log'), 'utf8')).not.toContain(
        'pr edit'
      );
    }
  );

  it.each([
    '.["11"].headRefOid = "0000000000000000000000000000000000000000"',
    '.["11"].baseRefName = "new-parent"',
    '.["11"].headRefName = "new-branch"',
    'del(.["11"].labels)',
  ])('refuses changed or incomplete publication identity: %s', expression => {
    const fx = fixture();
    changePrAfterRebase(fx, expression);
    const result = run(fx);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
    expect(git(fx.remote, 'rev-parse', 'grandchild')).toBe(fx.grandSha);
  });

  it('fails closed when the final metadata response is unreadable', () => {
    const fx = fixture();
    afterRebase(fx, `printf 'not JSON' > '${fx.dir}/state-fault'`);
    const result = run(fx);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
  });

  it('is idempotent: the retarget wake after a successful unstack is a no-op', () => {
    const fx = fixture();
    expect(run(fx).status).toBe(0);
    const rebased = git(fx.remote, 'rev-parse', 'child');
    const prs = JSON.parse(readFileSync(join(fx.dir, 'prs.json'), 'utf8'));
    prs[11] = { ...prs[11], headRefOid: rebased, baseRefName: 'main' };
    writeFileSync(join(fx.dir, 'prs.json'), JSON.stringify(prs));
    const again = run(fx, { OLD_BASE_REF: 'parent' });
    expect(again.status, again.stdout + again.stderr).toBe(0);
    expect(again.stdout).toContain('already unstacked');
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(rebased);
  });

  it('dry-run pushes nothing', () => {
    const fx = fixture();
    const result = run(fx, { DRY_RUN: '1' });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
    expect(git(fx.remote, 'rev-parse', 'grandchild')).toBe(fx.grandSha);
  });

  it('wakes on a merged parent or a retarget to main, on trusted main code', () => {
    expect(workflow).toContain('types: [edited, closed]');
    expect(workflow).toContain("github.event.changes.base.ref.from != ''");
    expect(workflow).toContain("github.event.pull_request.base.ref == 'main'");
    expect(workflow).toContain('github.event.pull_request.merged == true');
    expect(workflow).toContain(
      'github.event.pull_request.head.repo.full_name == github.repository'
    );
    expect(workflow).toContain('-f base="$MERGED_HEAD_REF"');
    expect(workflow).toContain(
      'group: unstack-merged-parent-${{ matrix.child }}'
    );
    expect(workflow).toContain('ref: main');
    expect(workflow).toContain(
      '# controller-hop-exception: jovie-controller-hop/v1'
    );
    // Admission goes through green enroll's per-PR dispatch and is frozen with the queue.
    expect(workflow).toContain("vars.QUEUE_FREEZE != '1'");
    expect(workflow).not.toContain('--auto');
  });

  it('hands the unstacked child to green enroll and never writes the queue itself', () => {
    const fx = fixture();
    const result = run(fx, { DRY_RUN: '1', ADMIT_AFTER_UNSTACK: '1' });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('would dispatch green enroll for #11');
    const source = readFileSync(script, 'utf8');
    expect(source).not.toMatch(/enqueuePullRequest|enablePullRequestAutoMerge/);
    expect(source).not.toMatch(/pr merge[^\n]*--auto/);
    expect(git(fx.remote, 'rev-parse', 'child')).toBe(fx.childSha);
  });
});
