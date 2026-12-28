import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
  keyMatches,
  mediaGuardPassed,
  packSourceReadTests,
  pathKeys,
  pathSelectsWebSourceReadGuard,
  selectSourceReadTests,
  sourceReadRunnerArgs,
  sourceReadTests,
  sourceReadTestWeight,
  WEB_SOURCE_READ_DURATIONS,
  WEB_SOURCE_READ_GUARD_INPUTS,
} from '../web-source-read-tests.mjs';
import { commitMutationFixture } from './fixtures/mutation-git-receipt.mjs';

const ROOT = join(import.meta.dirname, '../../..');
const selector = join(ROOT, 'scripts/lib/web-source-read-tests.mjs');
const media = 'tests/unit/ci/playwright-artifact-secrets.test.ts';
const listSelection = (...args) =>
  spawnSync(process.execPath, [selector, '--list', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });

test('working-tree preflight and committed PR scope dispatch the Storybook contract on the same workflow edit', () => {
  const root = mkdtempSync(join(tmpdir(), 'workflow-selection-'));
  const contract = 'apps/web/tests/unit/ci/storybook-artifact-contract.test.ts';
  const workflow = '.github/workflows/ci.yml';
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
    ),
    HOME: root,
    CI_BASE_REF: 'base',
    GITHUB_BASE_REF: 'main',
    GITHUB_EVENT_NAME: 'pull_request',
  };
  function run(command, args) {
    const result = spawnSync(command, args, {
      cwd: root,
      env,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  const list = (...args) =>
    run(process.execPath, [selector, '--list', ...args]);
  try {
    for (const file of [contract, workflow])
      mkdirSync(join(root, dirname(file)), { recursive: true });
    copyFileSync(join(ROOT, contract), join(root, contract));
    writeFileSync(
      join(root, workflow),
      'run: guard-playwright-artifacts.mjs --run --\n'
    );
    commitMutationFixture(root, env);
    run('git', ['branch', 'base']);
    run('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    writeFileSync(
      join(root, workflow),
      'run: node scripts/ci/storybook-surface-matrix.mjs\n'
    );
    assert.match(
      list('--worktree'),
      /tests\/unit\/ci\/storybook-artifact-contract\.test\.ts/
    );
    assert.doesNotMatch(list(), /storybook-artifact-contract/);
    commitMutationFixture(root, env);
    assert.match(
      list(),
      /tests\/unit\/ci\/storybook-artifact-contract\.test\.ts/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('publication source-read uses the CI test budget', () => {
  const args = sourceReadRunnerArgs(['tests/unit/ci/deploy-workflow.test.ts']);
  assert.ok(args.includes('--testTimeout=60000'));
  assert.equal(args.at(-1), 'tests/unit/ci/deploy-workflow.test.ts');
});

test('a source shard hands its packed bin to the runner without re-splitting it', () => {
  const selected = [
    'tests/unit/slow.test.ts',
    'tests/unit/fast.test.ts',
    'tests/unit/medium.test.ts',
  ];
  const durations = {
    defaultFileMs: 1,
    files: {
      'tests/unit/slow.test.ts': 900,
      'tests/unit/medium.test.ts': 500,
    },
  };
  const bins = packSourceReadTests(selected, 2, durations);
  assert.deepEqual(bins, [
    ['tests/unit/slow.test.ts'],
    ['tests/unit/fast.test.ts', 'tests/unit/medium.test.ts'],
  ]);
  const bin = bins[0];
  const args = sourceReadRunnerArgs(bin, {});
  // Forwarding --shard would split the bin again and drop half the contracts.
  assert.equal(args.filter(arg => arg.startsWith('--shard=')).length, 0);
  assert.deepEqual(args.slice(-bin.length), bin);
  assert.deepEqual(
    args.filter(arg => arg.startsWith('--testTimeout=')),
    ['--testTimeout=60000']
  );
  assert.deepEqual(
    sourceReadRunnerArgs(bin, { VITEST_LOCAL_MAX_WORKERS: '2' }).filter(arg =>
      arg.startsWith('--maxWorkers=')
    ),
    ['--maxWorkers=2']
  );
});

test('the packed bins are an exact partition of the selected suite', () => {
  const selected = sourceReadTests().map(test =>
    test.slice('apps/web/'.length)
  );
  assert.ok(
    selected.length >= 60,
    `expected the disk-read suite, got ${selected.length}`
  );
  const bins = packSourceReadTests(selected, 8);
  assert.equal(bins.length, 8);
  const union = bins.flat();
  assert.equal(union.length, selected.length, 'a file is packed twice');
  assert.deepEqual([...union].sort(), [...selected].sort());
  for (const bin of bins) {
    assert.deepEqual(bin, [...bin].sort(), 'bin order is not deterministic');
  }
  // Packing is independent of the input order every shard happens to see.
  const reversed = packSourceReadTests([...selected].reverse(), 8);
  assert.deepEqual(reversed, bins);
  // LPT invariant: no file can move to a lighter bin and improve the balance.
  const weight = file => sourceReadTestWeight(file);
  const loads = bins.map(bin => bin.reduce((ms, file) => ms + weight(file), 0));
  const lightest = Math.min(...loads);
  bins.forEach((bin, index) => {
    for (const file of bin) {
      assert.ok(
        loads[index] - weight(file) <= lightest + 1e-9,
        `${file} could move to a lighter contract shard`
      );
    }
  });
});

test('the duration ledger only lists disk-read tests that still exist', () => {
  const known = new Set(
    sourceReadTests().map(test => test.slice('apps/web/'.length))
  );
  const stale = Object.keys(WEB_SOURCE_READ_DURATIONS.files).filter(
    file => !known.has(file)
  );
  assert.deepEqual(stale, [], 'drop renamed ledger entries');
});

test('the CLI never reads --shard as a changed path and rejects an invalid shard', () => {
  const listed = listSelection('--shard=3/8', 'apps/web/components/');
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /shard 3\/8/u);
  const invalid = listSelection('--shard=nope');
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Invalid source guard shard/u);
});

test('a local worker cap changes only concurrency, preserving every test and budget', () => {
  const selected = ['tests/unit/first.test.ts', 'tests/unit/second.test.ts'];
  const normal = sourceReadRunnerArgs(selected, {});
  const bounded = sourceReadRunnerArgs(selected, {
    VITEST_LOCAL_MAX_WORKERS: '1',
  });
  assert.deepEqual(
    bounded,
    normal.map(arg => (arg === '--maxWorkers=4' ? '--maxWorkers=1' : arg))
  );
});

test('CI retains four workers and invalid local limits retain the default', () => {
  const selected = ['tests/unit/first.test.ts'];
  const normal = sourceReadRunnerArgs(selected, {});
  assert.ok(normal.includes('--maxWorkers=4'));
  assert.deepEqual(
    sourceReadRunnerArgs(selected, {
      CI: 'true',
      VITEST_LOCAL_MAX_WORKERS: '1',
    }),
    normal
  );
  for (const limit of ['', '0', '-1', '1.5', '1junk', 'invalid', '99']) {
    assert.deepEqual(
      sourceReadRunnerArgs(selected, { VITEST_LOCAL_MAX_WORKERS: limit }),
      normal,
      `local limit ${JSON.stringify(limit)}`
    );
  }
});

test('path keys keep path literals, join runs, file names and route groups', () => {
  const keys = pathKeys(`
    import { readFileSync } from 'node:fs';
    const SHELL_ROOT = path.join(WEB_ROOT, 'app', 'app', '(shell)');
    const css = readFileSync(join(WEB_ROOT, 'styles', 'tailwind-foundation.css'));
    const specs = globSync('tests/e2e/storybook-*.spec.ts');
    const budgets = '../../scripts/route-js-budgets.json';
    const alias = '@/components/organisms/Sidebar';
  `);
  for (const key of [
    'app/app/(shell)',
    'styles/tailwind-foundation.css',
    'tests/e2e/storybook-*.spec.ts',
    'scripts/route-js-budgets.json',
    'components/organisms/Sidebar',
    '(shell)',
  ])
    assert.ok(keys.has(key), key);
  // Bare words, workspace roots and match-all globs name everything.
  for (const key of [
    'app',
    'node:fs',
    'apps/web',
    'apps/web/**',
    '**/*',
    '*/*',
  ])
    assert.ok(!keys.has(key), key);
  assert.ok(!pathKeys("const root = 'apps/web';").has('apps/web'));
  assert.ok(!pathKeys("globSync('**/*')").size);
});

test('keys match changed paths on whole segments, web-relative or repo-relative', () => {
  const page = 'apps/web/app/app/(shell)/admin/inbox/page.tsx';
  assert.ok(keyMatches('app/app/(shell)', page));
  assert.ok(keyMatches('apps/web/app', page));
  assert.ok(keyMatches('(shell)', page));
  assert.ok(keyMatches('page.tsx', page));
  assert.ok(
    keyMatches('baseline.json', 'apps/web/scripts/fixtures/baseline.json')
  );
  assert.ok(
    keyMatches('package.json', 'package.json'),
    'bare keys still select repo-root files'
  );
  assert.ok(
    keyMatches('turbo.json', 'turbo.json'),
    'bare keys still select other repo-root files'
  );
  assert.ok(
    !keyMatches('baseline.json', 'scripts/swift-arch/baseline.json'),
    'bare filenames must not match nested paths outside apps/web'
  );
  assert.ok(
    !keyMatches('package.json', 'scripts/foo/package.json'),
    'bare package.json must not match nested non-web package.json'
  );
  assert.ok(!keyMatches('app/app/(sh', page));
  assert.ok(!keyMatches('apps/web/application', page));
  assert.ok(
    keyMatches(
      'tests/e2e/storybook-*.spec.ts',
      'apps/web/tests/e2e/storybook-new-surface.spec.ts'
    )
  );
  assert.ok(
    !keyMatches(
      'tests/e2e/storybook-*.spec.ts',
      'apps/web/tests/e2e/nested/storybook-x.spec.ts'
    )
  );
  assert.ok(
    keyMatches(
      'components/organisms/Sidebar',
      'apps/web/components/organisms/Sidebar.tsx'
    )
  );
  assert.ok(
    !keyMatches(
      'components/organisms/Sidebar',
      'apps/web/components/organisms/SidebarRail.tsx'
    )
  );
  assert.ok(keyMatches('.github/workflows/ci.yml', '.github/workflows/ci.yml'));
});

test('selects only disk-reading tests whose keys name a changed path', () => {
  const root = mkdtempSync(join(tmpdir(), 'web-source-read-'));
  const write = (path, body) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  };
  try {
    write(
      'apps/web/tests/unit/routes/shell-nav.test.ts',
      "import fs from 'node:fs';\nconst dir = join(ROOT, 'app', 'app', '(shell)');\n"
    );
    write(
      'apps/web/tests/unit/imports-only.test.ts',
      "import { Shell } from '@/app/app/(shell)/layout';\n"
    );
    write(
      'apps/web/tests/unit/css.test.ts',
      "import { readFileSync } from 'node:fs';\nreadFileSync(join(R, 'styles', 'base.css'));\n"
    );
    write(
      'apps/web/tests/unit/ci/browser.test.ts',
      "import { readFileSync } from 'node:fs';\nreadFileSync('.github/workflows/ci.yml');\nspawnSync('pnpm', ['exec', 'playwright', 'test']);\n"
    );
    write(
      'apps/web/tests/unit/ci/chromium.test.ts',
      "import fs from 'node:fs';\nfs.readFileSync('.github/workflows/ci.yml');\nawait chromium.launch();\n"
    );
    // Browser-launching tests need installed browsers; the shards run them.
    assert.deepEqual(sourceReadTests(root), [
      'apps/web/tests/unit/css.test.ts',
      'apps/web/tests/unit/routes/shell-nav.test.ts',
    ]);
    assert.deepEqual(
      selectSourceReadTests(['apps/web/app/app/(shell)/admin/inbox/page.tsx'], {
        root,
      }),
      ['apps/web/tests/unit/routes/shell-nav.test.ts']
    );
    assert.deepEqual(
      selectSourceReadTests(['apps/web/tests/unit/css.test.ts'], { root }),
      ['apps/web/tests/unit/css.test.ts']
    );
    assert.deepEqual(
      selectSourceReadTests(['apps/ios/Jovie/App.swift'], { root }),
      []
    );
    assert.deepEqual(selectSourceReadTests([], { root }), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Guards that ejected merge groups after a green PR CI (7 days to 10-12),
// with the path the culprit PR changed.
test('guard inputs are a superset of every merge-group ejection path we recovered', () => {
  for (const changed of [
    'apps/web/app/app/(shell)/admin/inbox/page.tsx',
    'apps/web/tests/e2e/storybook-new-surface.spec.ts',
    'apps/web/styles/tailwind-foundation.css',
    'apps/web/components/organisms/NewPanel.tsx',
    'README.md',
    'package.json',
    '.github/workflows/ci.yml',
    'scripts/ci-fast-lanes.mjs',
    '.github/scripts/guard-playwright-artifacts.mjs',
    '.github/actions/upload-safe-playwright-artifact/action.yml',
    'packages/ui/src/button.tsx',
    'canon/invariants.jsonl',
    'docs/marketing/guide.md',
    'AGENTS.md',
  ]) {
    assert.ok(
      WEB_SOURCE_READ_GUARD_INPUTS.test(changed),
      `prefilter must admit ${changed}`
    );
    assert.ok(
      pathSelectsWebSourceReadGuard(changed),
      `helper must admit ${changed}`
    );
  }
  for (const outside of [
    'apps/ios/Jovie/App.swift',
    'apps/macos/Jovie/App.swift',
    '.github/MERGE_QUEUE.md',
    'LICENSE',
    '.agents/skills/gstack/README.md',
  ]) {
    assert.ok(
      !WEB_SOURCE_READ_GUARD_INPUTS.test(outside),
      `prefilter may skip ${outside}`
    );
  }
});

test('when every changed path is outside selection roots, the CLI skips the catalog walk', () => {
  const result = listSelection('apps/ios/Jovie/App.swift');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /diff outside selection roots/);
  assert.doesNotMatch(result.stdout, /^tests\//m);
});

test('selects the guards that escaped PR CI for the paths that broke them', () => {
  const tests = sourceReadTests(ROOT);
  for (const [guard, changed] of [
    ...[
      '.github/workflows/ci.yml',
      '.github/scripts/guard-playwright-artifacts.mjs',
      '.github/actions/upload-safe-playwright-artifact/action.yml',
      'scripts/lib/__tests__/ci-workflow-shell-source.mjs',
    ].map(path => [
      'apps/web/tests/unit/ci/storybook-artifact-contract.test.ts',
      path,
    ]),
    [
      'apps/web/tests/unit/ci/e2e-shared-identity-fixture-guard.test.ts',
      'apps/web/tests/e2e/storybook-public-playlist-cta-token-parity.spec.ts',
    ],
    [
      'apps/web/tests/unit/routes/shell-nav-coverage.test.ts',
      'apps/web/app/app/(shell)/admin/inbox/page.tsx',
    ],
    [
      'apps/web/tests/unit/e2e/storybook-attachment-names.test.ts',
      'apps/web/tests/e2e/storybook-new-surface.spec.ts',
    ],
    [
      'apps/web/tests/unit/design-system/ambiguous-text-base.test.ts',
      'apps/web/styles/tailwind-foundation.css',
    ],
    [
      'apps/web/tests/unit/design-system/app-screen-canvas-manifest.test.ts',
      'apps/web/components/organisms/NewPanel.tsx',
    ],
  ])
    assert.ok(
      selectSourceReadTests([changed], { root: ROOT, tests }).includes(guard),
      `${guard} <- ${changed}`
    );
});

test('the CLI lists the selection from the checkout it runs in', () => {
  const result = listSelection('apps/web/app/app/(shell)/admin/inbox/page.tsx');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /disk-reading web test\(s\) name a changed path/);
  assert.match(
    result.stdout,
    /^tests\/unit\/routes\/shell-nav-coverage\.test\.ts$/m
  );
});

test('Playwright specs add the media case once alongside ordinary disk readers', () => {
  const specs = listSelection(
    'apps/web/tests/e2e/golden-path.spec.ts',
    'apps/web/tests/e2e/storybook-hero.spec.ts'
  );
  assert.equal(specs.status, 0, specs.stderr);
  const files = specs.stdout.split('\n');
  assert.equal(files.filter(file => file === media).length, 1);
  assert.ok(files.includes('tests/unit/e2e/golden-path-preview.test.ts'));
  const unrelated = listSelection('apps/web/tests/unit/example.test.ts');
  assert.equal(unrelated.status, 0, unrelated.stderr);
  assert.ok(!unrelated.stdout.includes(media));
});

test('an empty, skipped or unrelated result cannot pass the media guard', () => {
  const title =
    'keeps configs reporter-safe and always emits JSON flaky status in CI';
  const name = `/checkout/apps/web/${media}`;
  const passed = (...assertionResults) =>
    mediaGuardPassed(
      JSON.stringify({ testResults: [{ name, assertionResults }] })
    );
  assert.equal(passed(), false);
  assert.equal(passed({ title, status: 'pending' }), false);
  assert.equal(passed({ title: 'other', status: 'passed' }), false);
  assert.equal(passed({ title, status: 'passed' }), true);
});

test('never selects browser-launching tests, even for a workflow they read', () => {
  const selected = selectSourceReadTests(['.github/workflows/ci.yml'], {
    root: ROOT,
  });
  assert.ok(!selected.includes(`apps/web/${media}`));
  assert.ok(!sourceReadTests(ROOT).includes(`apps/web/${media}`));
});

test('selects the browser-free Storybook artifact contract on producer changes', () => {
  const test = 'apps/web/tests/unit/ci/storybook-artifact-contract.test.ts';
  for (const path of [
    '.github/workflows/ci.yml',
    'scripts/ci/storybook-surface-matrix.mjs',
  ]) {
    assert.ok(pathSelectsWebSourceReadGuard(path));
    assert.ok(selectSourceReadTests([path], { root: ROOT }).includes(test));
  }
});
