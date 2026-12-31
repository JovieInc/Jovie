import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ratchetViolations,
  main as skewGuard,
  tighten,
  untrustedHeadExecutions,
} from '../../workflow-dependency-skew-guard.mjs';
import {
  coveredScripts,
  executedScriptPaths,
  sparseImportGaps,
} from '../sparse-checkout-closure.mjs';
import {
  repositorySparseImportGaps,
  sparseCheckoutLists,
  syncGeneratedSparseLists,
} from '../workflow-sparse-checkout.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

describe('sparse-checkout import closure', () => {
  it('fails when a checked-out script imports a file the sparse list omits', () => {
    const root = mkdtempSync(join(tmpdir(), 'sparse-closure-'));
    try {
      mkdirSync(join(root, 'scripts/lib'), { recursive: true });
      writeFileSync(
        join(root, 'scripts/lib/entry.mjs'),
        "import { failureDisposition } from './github-installation-quota.mjs';\nexport const run = failureDisposition;\n"
      );
      writeFileSync(
        join(root, 'scripts/lib/github-installation-quota.mjs'),
        'export function failureDisposition() { return { code: 1, softFailed: false }; }\n'
      );
      writeFileSync(
        join(root, 'scripts/lib/guarded.mjs'),
        "export async function load() {\n  try {\n    return await import('./github-installation-quota.mjs');\n  } catch {\n    return null;\n  }\n}\n"
      );
      writeFileSync(
        join(root, 'scripts/lib/unguarded.mjs'),
        "export const loaded = import('./github-installation-quota.mjs');\n"
      );
      const gaps = sparseImportGaps(root, ['scripts/lib/entry.mjs'], 'fixture');
      expect(gaps).toEqual([
        'fixture: scripts/lib/entry.mjs imports scripts/lib/github-installation-quota.mjs, which is not in the sparse-checkout',
      ]);
      expect(
        sparseImportGaps(
          root,
          [
            'scripts/lib/entry.mjs',
            'scripts/lib/github-installation-quota.mjs',
          ],
          'fixture'
        )
      ).toEqual([]);
      expect(
        sparseImportGaps(root, ['scripts/lib/guarded.mjs'], 'fixture')
      ).toEqual([]);
      expect(
        sparseImportGaps(root, ['scripts/lib/unguarded.mjs'], 'fixture')
      ).toEqual([
        'fixture: scripts/lib/unguarded.mjs imports scripts/lib/github-installation-quota.mjs, which is not in the sparse-checkout',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails when a job's local action runs a script the sparse list omits", () => {
    const root = mkdtempSync(join(tmpdir(), 'sparse-action-'));
    try {
      mkdirSync(join(root, '.github/workflows'), { recursive: true });
      mkdirSync(join(root, '.github/actions/report'), { recursive: true });
      mkdirSync(join(root, 'scripts'), { recursive: true });
      writeFileSync(
        join(root, '.github/actions/report/action.yml'),
        'runs:\n  using: composite\n  steps:\n    - shell: bash\n      run: node scripts/intake.mjs\n'
      );
      writeFileSync(join(root, 'scripts/intake.mjs'), 'export {};\n');
      writeFileSync(join(root, 'scripts/guard.mjs'), 'export {};\n');
      /** @param {string} list @param {string} usesLine */
      const workflow = (list, usesLine) =>
        [
          'name: guard',
          'jobs:',
          '  guard:',
          '    runs-on: ubuntu-24.04',
          '    steps:',
          '      - uses: actions/checkout@v7',
          '        with:',
          '          sparse-checkout: |',
          ...list.split(' ').map(path => `            ${path}`),
          '      - run: node scripts/guard.mjs',
          usesLine,
          '',
        ].join('\n');
      const write = (/** @type {string} */ text) =>
        writeFileSync(join(root, '.github/workflows/guard.yml'), text);

      write(
        workflow(
          '.github/actions/report scripts/guard.mjs',
          '      - uses: ./.github/actions/report'
        )
      );
      expect(repositorySparseImportGaps(root)).toEqual([
        'guard.yml guard: scripts/intake.mjs is executed but not sparse-checked out',
      ]);

      write(
        workflow(
          '.github/actions/report scripts/guard.mjs scripts/intake.mjs',
          '      - uses: ./.github/actions/report'
        )
      );
      expect(repositorySparseImportGaps(root)).toEqual([]);

      write(
        workflow(
          'scripts/guard.mjs',
          "      - if: ${{ hashFiles('.github/actions/report/action.yml') != '' }}\n        uses: ./.github/actions/report"
        )
      );
      expect(repositorySparseImportGaps(root)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps every sparse-checked-out script import inside that workflow list', () => {
    expect(repositorySparseImportGaps(REPO_ROOT)).toEqual([]);
  });

  it('keeps the installation-quota helper in the sparse checkouts whose scripts import it', () => {
    const cacheGc = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/actions-cache-gc.yml'),
      'utf8'
    );
    const linearSync = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/linear-sync-on-merge.yml'),
      'utf8'
    );
    const mutationDiff = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/mutation-diff.yml'),
      'utf8'
    );
    const production = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/production-controller.yml'),
      'utf8'
    );
    const staging = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/staging-controller.yml'),
      'utf8'
    );
    for (const workflow of [cacheGc, linearSync]) {
      for (const list of sparseCheckoutLists(workflow)) {
        const scripts = coveredScripts(REPO_ROOT, list);
        const reachesHelper = scripts.some(rel => {
          const source = readFileSync(join(REPO_ROOT, rel), 'utf8');
          return (
            source.includes('github-installation-quota.mjs') ||
            rel.endsWith('github-installation-quota.mjs')
          );
        });
        if (!reachesHelper) continue;
        expect(list).toContain('scripts/lib/github-installation-quota.mjs');
      }
    }
    // Full checkout. A later sparse list that drops the helper fails the
    // repository closure test above once the helper is a local import.
    expect(mutationDiff).toContain(
      'node scripts/lib/github-installation-quota.mjs soft-fail --'
    );
    expect(mutationDiff).not.toContain('sparse-checkout:');
    // These jobs resolve main over git and hold REST in shell. They do not
    // import the Node helper, so their sparse lists must not pretend to.
    expect(production).not.toContain('github-installation-quota.mjs');
    expect(staging).not.toContain('github-installation-quota.mjs');
    expect(
      sparseImportGaps(
        REPO_ROOT,
        [
          '.github/scripts/staging-release-source.mjs',
          '.github/scripts/production-superseded-catchup.mjs',
          '.github/scripts/production-lag-guard.mjs',
          '.github/scripts/staging-supersession-policy.mjs',
        ],
        'production release-source'
      )
    ).toEqual([]);
    expect(
      sparseImportGaps(
        REPO_ROOT,
        [
          '.github/scripts/release-lineage-gate.sh',
          '.github/scripts/resolve-main-sha.sh',
        ],
        'production coalesce'
      )
    ).toEqual([]);
    expect(
      sparseImportGaps(
        REPO_ROOT,
        [
          '.github/scripts/resolve-main-sha.sh',
          '.github/scripts/gh-api-hold.sh',
        ],
        'staging authorize'
      )
    ).toEqual([]);
  });
});

/**
 * @param {Record<string, string>} files
 */
function fixtureRepo(files) {
  const root = mkdtempSync(join(tmpdir(), 'dependency-skew-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const YIELD_ACTION = `name: Yield
runs:
  using: composite
  steps:
    - shell: bash
      run: node packages/api-client/cli.ts gh -- api x
`;

/**
 * @param {string} ref
 * @param {string} [extra]
 */
function workflowRunWorkflow(ref, extra = '') {
  return `name: Fixture
on:
  workflow_run:
    workflows: [CI]
    types: [completed]
jobs:
  gate:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${ref}
          fetch-depth: 1${extra}
      - uses: ./.github/actions/yield
      - run: node --experimental-strip-types scripts/entry.mjs
`;
}

describe('workflow dependency skew (JOV-17472)', () => {
  it('finds executed scripts behind node flags and in TypeScript', () => {
    expect(
      executedScriptPaths(
        'node --experimental-strip-types scripts/a.mjs --days 2\nnode --import tsx scripts/b.ts\nbash "scripts/c.sh"\nnode packages/api-client/cli.ts gh'
      )
    ).toEqual([
      'scripts/a.mjs',
      'scripts/b.ts',
      'scripts/c.sh',
      'packages/api-client/cli.ts',
    ]);
  });

  it('flags a workflow_run job that runs local code from the old PR head', () => {
    const folded = `>-
            \${{ github.event.workflow_run.head_repository.full_name == github.repository
            && github.event.workflow_run.head_sha || 'main' }}`;
    expect(
      untrustedHeadExecutions('fixture.yml', workflowRunWorkflow(folded))
    ).toEqual([
      "fixture.yml gate: runs .github/actions/yield from a checkout of the triggering run's head (workspace root); check out trusted main for actions and scripts and read PR content into its own path",
      "fixture.yml gate: runs scripts/entry.mjs from a checkout of the triggering run's head (workspace root); check out trusted main for actions and scripts and read PR content into its own path",
    ]);
    expect(
      untrustedHeadExecutions('fixture.yml', workflowRunWorkflow('main'))
    ).toEqual([]);
    expect(
      untrustedHeadExecutions(
        'fixture.yml',
        workflowRunWorkflow(
          '${{ github.event.workflow_run.head_sha }}',
          '\n          # head-checkout-exception: analyzes this exact main commit'
        )
      )
    ).toEqual([]);
    const prContentInOwnPath = workflowRunWorkflow('main').replace(
      '      - uses: ./.github/actions/yield',
      `      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: \${{ github.event.workflow_run.head_sha }}
          path: pr
      - uses: ./.github/actions/yield`
    );
    expect(untrustedHeadExecutions('fixture.yml', prContentInOwnPath)).toEqual(
      []
    );
    expect(
      untrustedHeadExecutions(
        'fixture.yml',
        workflowRunWorkflow(
          '${{ github.event.workflow_run.head_sha }}'
        ).replace(/workflow_run:\n(?: {4}.*\n)+/, 'push:\n')
      )
    ).toEqual([]);
  });

  it('generates a marked sparse list from the job closure', () => {
    const workflow = workflowRunWorkflow(
      'main',
      `
          # sparse-closure: .nvmrc data/routing.json
          sparse-checkout: |
            .nvmrc
            scripts/
          sparse-checkout-cone-mode: false`
    );
    const root = fixtureRepo({
      '.nvmrc': '24\n',
      'data/routing.json': '{}\n',
      '.github/actions/yield/action.yml': YIELD_ACTION,
      'packages/api-client/cli.ts': "import { gh } from './gh.ts';\ngh();\n",
      'packages/api-client/gh.ts': 'export function gh() {}\n',
      'scripts/entry.mjs':
        "import { helper } from './lib/helper.mjs';\nhelper();\n",
      'scripts/lib/helper.mjs':
        "import '../../apps/web/lib/constants/models.ts';\nexport function helper() {}\n",
      'apps/web/lib/constants/models.ts': 'export const MODEL = "x";\n',
      'scripts/unrelated.mjs': 'export {};\n',
    });
    try {
      const { text, errors } = syncGeneratedSparseLists(root, workflow);
      expect(errors).toEqual([]);
      expect(sparseCheckoutLists(text)).toEqual([
        [
          '.github/actions/yield',
          '.nvmrc',
          'apps/web/lib/constants/models.ts',
          'data/routing.json',
          'packages/api-client/cli.ts',
          'packages/api-client/gh.ts',
          'scripts/entry.mjs',
          'scripts/lib/helper.mjs',
        ],
      ]);
      expect(text).toContain('# sparse-closure: .nvmrc data/routing.json');
      expect(text).toContain('          sparse-checkout-cone-mode: false');
      expect(syncGeneratedSparseLists(root, text).text).toBe(text);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports a marker root or import that does not exist', () => {
    const workflow = workflowRunWorkflow(
      'main',
      `
          # sparse-closure: gone.json
          sparse-checkout: |
            gone.json`
    );
    const root = fixtureRepo({
      '.github/actions/yield/action.yml': 'name: Yield\n',
      'scripts/entry.mjs': "import './missing.mjs';\n",
    });
    try {
      expect(syncGeneratedSparseLists(root, workflow).errors.sort()).toEqual([
        'gate: gone.json does not exist',
        'gate: scripts/entry.mjs imports ./missing.mjs, which does not resolve',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('ratchets hand-written sparse lists down only', () => {
    expect(
      ratchetViolations({ 'a.yml': 2, 'b.yml': 1 }, { 'a.yml': 2 })
    ).toEqual([{ file: 'b.yml', found: 1, allowed: 0 }]);
    expect(ratchetViolations({ 'a.yml': 3 }, { 'a.yml': 2 })).toEqual([
      { file: 'a.yml', found: 3, allowed: 2 },
    ]);
    expect(
      tighten({ 'a.yml': 1, 'new.yml': 4 }, { 'a.yml': 2, 'gone.yml': 1 })
    ).toEqual({ 'a.yml': 1 });
  });

  it('fails a new hand-written list and passes once it is generated', () => {
    const handWritten = workflowRunWorkflow(
      'main',
      `
          sparse-checkout: |
            scripts/entry.mjs`
    );
    const root = fixtureRepo({
      '.github/workflows/fixture.yml': handWritten,
      '.github/actions/yield/action.yml': 'name: Yield\n',
      'scripts/entry.mjs': 'export {};\n',
      'scripts/lib/sparse-checkout-handwritten.ratchet.json':
        '{"schema":"jovie.sparse-checkout-handwritten-ratchet/v1","entries":{}}\n',
    });
    try {
      expect(skewGuard([], root)).toBe(1);
      writeFileSync(
        join(root, '.github/workflows/fixture.yml'),
        handWritten.replace(
          '          sparse-checkout: |',
          '          # sparse-closure:\n          sparse-checkout: |'
        )
      );
      expect(skewGuard([], root)).toBe(1);
      expect(skewGuard(['--write'], root)).toBe(0);
      expect(skewGuard([], root)).toBe(0);
      expect(
        sparseCheckoutLists(
          readFileSync(join(root, '.github/workflows/fixture.yml'), 'utf8')
        )
      ).toEqual([['.github/actions/yield', 'scripts/entry.mjs']]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('passes a source tree without workflows', () => {
    const root = fixtureRepo({ 'scripts/entry.mjs': 'export {};\n' });
    try {
      expect(skewGuard([], root)).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('holds the repository: trusted heads, current generated lists, ratchet', () => {
    expect(skewGuard([], REPO_ROOT)).toBe(0);
  });
});
