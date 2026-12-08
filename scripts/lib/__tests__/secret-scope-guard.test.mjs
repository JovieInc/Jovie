import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  INFRA_SECRETS,
  main,
  RATCHET_PATH,
  scanWorkflows,
  secretRefs,
  tighten,
  violations,
} from '../../secret-scope-guard.mjs';

const policy = {
  schema: 'jovie.test-network-allowlist/v1',
  providers: [
    {
      id: 'stripe',
      secrets: ['STRIPE_SECRET_KEY'],
      tier: 'T1',
      liveIn: 'never',
    },
  ],
};
const path = '.github/workflows/test.yml';
const workflow = (trigger, secret) =>
  `on: ${trigger === 'schedule' ? "{schedule: [{cron: '0 0 * * *'}]}" : trigger}\njobs:\n  unit:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: test\n        env:\n          KEY: \${{ secrets.${secret} }}\n`;

describe('PR and merge-group secret scopes', () => {
  it('runs advisory in the shared preflight/Source Validation lane and discovers its tests', async () => {
    const { SOURCE_GUARDS, SCRIPT_CONTRACT_VITEST_TESTS } = await import(
      '../../ci-fast-lanes.mjs'
    );
    const lane = SOURCE_GUARDS.find(guard => guard.id === 'external-api-guard');
    expect(lane.command).toMatch(/secret-scope-guard\.mjs['"]? --advisory/u);
    expect(lane.inputs.test('config/test-network-allowlist.json')).toBe(true);
    expect(
      lane.inputs.test('scripts/lib/secret-scope-guard.ratchet.json')
    ).toBe(true);
    expect(SCRIPT_CONTRACT_VITEST_TESTS).toContain(
      'scripts/lib/__tests__/secret-scope-guard.test.mjs'
    );
  });
  it('deliberate red: rejects a new secret on each PR/MQ event but not schedule-only', () => {
    for (const event of [
      'pull_request',
      'pull_request_target',
      'merge_group',
    ]) {
      const counts = scanWorkflows(
        { [path]: workflow(event, 'NEW_PROVIDER_KEY') },
        policy
      );
      expect(violations(counts, {})).toEqual([
        [`${path}#unit#NEW_PROVIDER_KEY`, 1],
      ]);
    }
    expect(
      scanWorkflows(
        { [path]: workflow('schedule', 'NEW_PROVIDER_KEY') },
        policy
      )
    ).toEqual({});
  });
  it('does not let a live-contract row grant PR access to provider secrets', () => {
    const livePolicy = {
      providers: [
        {
          id: 'ai',
          tier: 'T2',
          liveIn: 'live-contract',
          secrets: ['OPENAI_API_KEY'],
        },
      ],
    };
    expect(
      Object.keys(
        scanWorkflows(
          { [path]: workflow('merge_group', 'OPENAI_API_KEY') },
          livePolicy
        )
      )
    ).toHaveLength(1);
    expect(
      Object.keys(
        scanWorkflows(
          { [path]: workflow('pull_request', 'STRIPE_SECRET_KEY') },
          policy
        )
      )
    ).toHaveLength(1);
  });
  it('permits documented CI infrastructure and restricts Linear to issue automation', () => {
    for (const secret of Object.keys(INFRA_SECRETS).filter(
      secret => secret !== 'LINEAR_API_KEY'
    ))
      expect(
        scanWorkflows({ [path]: workflow('merge_group', secret) }, policy),
        secret
      ).toEqual({});
    expect(
      Object.keys(
        scanWorkflows(
          { [path]: workflow('pull_request', 'LINEAR_API_KEY') },
          policy
        )
      )
    ).toHaveLength(1);
    expect(
      Object.keys(
        scanWorkflows(
          {
            [path]: workflow('pull_request', 'LINEAR_API_KEY').replace(
              '  unit:',
              '  linear-sync:'
            ),
          },
          policy
        )
      )
    ).toHaveLength(1);
    expect(
      scanWorkflows(
        {
          '.github/workflows/linear-sync-on-merge.yml': workflow(
            'pull_request',
            'LINEAR_API_KEY'
          ).replace('  unit:', '  sync_done:'),
        },
        policy
      )
    ).toEqual({});
  });
  it('follows local reusable jobs and includes workflow-wide environment references', () => {
    const child = '.github/workflows/child.yml';
    const workflows = {
      [path]: `on: [push, merge_group]\nenv:\n  KEY: \${{ secrets.GLOBAL_KEY }}\njobs:\n  call:\n    uses: ./${child}\n    secrets: inherit\n`,
      [child]: workflow('workflow_call', 'CHILD_KEY'),
    };
    const counts = scanWorkflows(workflows, policy);
    expect(Object.keys(counts)).toEqual(
      expect.arrayContaining([
        `${path}#call#GLOBAL_KEY`,
        `${path}#call#*inherit*`,
        `${child}#unit#CHILD_KEY`,
      ])
    );
    expect(() => scanWorkflows({ [path]: workflows[path] }, policy)).toThrow(
      /Missing/
    );
  });
  it('follows downstream workflow_run chains without treating branch conditions as permission grants', () => {
    const child = '.github/workflows/after.yml';
    const counts = scanWorkflows(
      {
        [path]: 'name: CI\n' + workflow('merge_group', 'GITHUB_TOKEN'),
        [child]:
          "name: After\non: {workflow_run: {workflows: [CI], branches: [main]}}\njobs:\n  next:\n    env: {KEY: '${{ secrets.DOWNSTREAM_KEY }}'}\n",
        '.github/workflows/other.yml':
          "on: {workflow_run: {workflows: [Unrelated]}}\njobs:\n  unit:\n    env: {KEY: '${{ secrets.UNREACHABLE_KEY }}'}\n",
        '.github/workflows/last.yml':
          "on: {workflow_run: {workflows: [After]}}\njobs:\n  last:\n    env: {KEY: '${{ secrets.LAST_KEY }}'}\n",
      },
      policy
    );
    expect(Object.keys(counts)).toEqual([
      `${child}#next#DOWNSTREAM_KEY`,
      '.github/workflows/last.yml#last#LAST_KEY',
    ]);
  });
  it('parses bracketed secrets, detects dynamic scopes, ignores comments and plain prose', () => {
    expect(
      secretRefs({
        run: "${{ secrets['stripe_secret_key'] }} ${{ secrets[env.KEY] }} ${{ toJSON(secrets) }}",
      })
    ).toEqual(['STRIPE_SECRET_KEY', '*dynamic*', '*dynamic*']);
    expect(secretRefs('echo secrets.NOT_AN_EXPRESSION')).toEqual([]);
    expect(
      scanWorkflows(
        {
          [path]:
            workflow('merge_group', 'GITHUB_TOKEN') +
            '# ${{ secrets.COMMENT }}\n',
        },
        policy
      )
    ).toEqual({});
  });
  it('cannot hide a reference behind quoted closing braces or repeated YAML aliases', () => {
    expect(secretRefs("${{ format('}}', secrets.NEW_KEY) }}")).toEqual([
      'NEW_KEY',
    ]);
    const shared = { key: '${{ secrets.REUSED_KEY }}' };
    expect(secretRefs({ one: shared, two: shared })).toEqual([
      'REUSED_KEY',
      'REUSED_KEY',
    ]);
    Object.assign(shared, { cycle: shared });
    expect(secretRefs(shared)).toEqual(['REUSED_KEY']);
    expect(() => secretRefs(Array(10001).fill(shared))).toThrow(/scan limit/);
  });
  it('freezes current refs per workflow/job/secret, never raising on write', () => {
    const before = { a: 2, b: 3 };
    expect(tighten({ a: 3, b: 1, c: 5 }, before)).toEqual({ a: 2, b: 1 });
    expect(tighten({}, before)).toEqual({});
    expect(violations({ a: 3, b: 1, c: 1 }, before)).toEqual([
      ['a', 3],
      ['c', 1],
    ]);
  });
  it('CLI bootstraps once, lowers only, returns red for growth and green in advisory', () => {
    const root = mkdtempSync(join(tmpdir(), 'secret-scope-'));
    try {
      for (const dir of ['.github/workflows', 'config', 'scripts/lib'])
        mkdirSync(join(root, dir), { recursive: true });
      // A local git index is required by the real scanner; never touches the parent checkout.
      expect(
        spawnSync('git', ['init', '--quiet'], {
          cwd: root,
          env: Object.fromEntries(
            Object.entries(process.env).filter(
              ([key]) => !key.startsWith('GIT_')
            )
          ),
        }).status
      ).toBe(0);
      writeFileSync(
        join(root, 'config/test-network-allowlist.json'),
        JSON.stringify(policy)
      );
      const file = join(root, path);
      writeFileSync(file, workflow('merge_group', 'OLD_KEY'));
      expect(main(['--bootstrap'], root)).toBe(0);
      expect(main(['--bootstrap'], root)).toBe(1);
      expect(main([], root)).toBe(0);
      vi.stubEnv('GIT_DIR', join(root, 'foreign.git'));
      expect(main([], root)).toBe(0);
      vi.unstubAllEnvs();
      writeFileSync(file, workflow('merge_group', 'NEW_KEY'));
      expect(main([], root)).toBe(1);
      expect(main(['--advisory'], root)).toBe(0);
      expect(main(['--write'], root)).toBe(0);
      expect(
        JSON.parse(readFileSync(join(root, RATCHET_PATH), 'utf8')).entries
      ).toEqual({});
      writeFileSync(
        join(root, RATCHET_PATH),
        JSON.stringify({ entries: { bad: 'NaN' } })
      );
      expect(main([], root)).toBe(1);
      writeFileSync(file, 'on: [');
      expect(main([], root)).toBe(1);
      expect(main(['--advisory'], root)).toBe(0);
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
