import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { STRUCTURAL_CI_CONTRACTS } from '../ci-fast-lanes.mjs';
import { readCiContext } from './ci-context.mjs';

/** Hosted control pole: automation-verify owns run-affected-tests coverage and
 * dominates the native-queue wall (~37s hosted). The three contract Vitest files
 * still serialize inside that suite when left there (~31s / ~26s / ~14s). Peel
 * all four into their own control slots so they overlap the residual coverage
 * bundle and source-admission (JOV-16231 Ready critical path).
 */
export const CI_CONTROL_AUTOMATION_VERIFY_TEST =
  'scripts/lib/__tests__/automation-verify.test.mjs';

/** Hosted Ready pole after #27409 / remasure #27433: single wf-contract Vitest
 * still serializes when left as one file. Vitest --shard is file-level only and
 * size-500 forbids a second oversized sibling, so complementary
 * JOVIE_WF_CONTRACT_PACK runners overlap under CONTROL_TEST_CONCURRENCY.
 * Hosted #27433: pack1 ~30s ended near the control tail after golden-path peel;
 * 2→3 shrinks that second-wave wall (JOV-16231; STOP +1 concurrency).
 * Hosted #27449: max pack still ~22.8s after admission-disk peel (Ready 135s);
 * 3→4 shrinks that second-wave wall (JOV-16231; STOP +1 concurrency).
 * The JOV-7573 argv-boundary suite peels beside them as its own ≤500-line file.
 */
export const CI_CONTROL_WORKFLOW_CONTRACT_TEST =
  'scripts/lib/__tests__/ci-fast-workflow-contract.test.mjs';
export const CI_CONTROL_WORKFLOW_CONTRACT_ARGV_TEST =
  'scripts/lib/__tests__/ci-fast-workflow-contract-argv.test.mjs';
export const CI_CONTROL_WORKFLOW_CONTRACT_PACK_RUNNER =
  'scripts/run-workflow-contract-pack.mjs';
export const CI_CONTROL_WORKFLOW_CONTRACT_PACKS = 4;

export const CI_CONTROL_HEAVY_SCRIPT_TESTS = [
  CI_CONTROL_AUTOMATION_VERIFY_TEST,
  'scripts/lib/__tests__/ci-fast-lanes.test.mjs',
  CI_CONTROL_WORKFLOW_CONTRACT_TEST,
  CI_CONTROL_WORKFLOW_CONTRACT_ARGV_TEST,
  'scripts/lib/__tests__/merge-group-workflow-contract.test.mjs',
];

/** Already covered by `pnpm test:rolling-ci-fx:coverage` (control stage tail).
 * Keeping them inside the residual native Vitest pool duplicates work and the
 * hosted 15s git-plan test starves under control concurrency + structural MG
 * load (merge-group `ci-fast (structural python)` on #27402).
 */
export const CI_CONTROL_NATIVE_DEDUPED_SCRIPT_TESTS = [
  'scripts/lib/__tests__/rolling-ci-fx.test.mjs',
  'scripts/lib/__tests__/rolling-ci-dispatch.test.mjs',
];

/** Owns its own coverage slot in `buildControlCoverageCommands`; must not also
 * serialize inside the native-misc residual packs (JOV-16231 Ready pole).
 */
export const CI_CONTROL_PRODUCTION_LANE_RANGE_TEST =
  'scripts/lib/__tests__/production-lane-range.test.mjs';

/** Hosted Ready pole after #27421: merge-queue-backend Vitest serialized inside
 * the native coverage pack (~control 106s wall). Peel into its own coverage
 * slot so it overlaps the residual native suite under CONTROL_TEST_CONCURRENCY
 * without raising concurrency above 6 (JOV-16231).
 */
export const CI_CONTROL_MERGE_QUEUE_BACKEND_TEST =
  'scripts/lib/__tests__/merge-queue-backend.test.mjs';

/** Hosted Ready pole after #27431: misc B ~39s was dominated by
 * golden-path-source-scope (~33s). Peel into its own first-wave slot so misc B
 * shrinks and test-coverage-audit is not blocked behind that wall (JOV-16231;
 * STOP +1 concurrency).
 *
 * Hosted #27438: that singleton still floored proofs at ~45s beside admission
 * ~44s. Split path-matrix vs edges into two Vitest commands so neither alone
 * floors the first wave (JOV-16231; STOP +1 concurrency). Peel ranking stays.
 *
 * Hosted #27443: admission-disk+ui still floored at ~25.6s; disk vs ui peels in
 * control-stage-order / run-affected-tests (JOV-16231; STOP +1 concurrency).
 */
export const CI_CONTROL_GOLDEN_PATH_SOURCE_SCOPE_TEST =
  'scripts/lib/__tests__/golden-path-source-scope.test.mjs';
export const CI_CONTROL_GOLDEN_PATH_SOURCE_SCOPE_EDGES_TEST =
  'scripts/lib/__tests__/golden-path-source-scope-edges.test.mjs';

/** Residual Vitest files that own the native-queue / merge-queue coverage
 * includes. Everything else peels to `native-residual` so the coverage pack
 * and the misc pack overlap under CONTROL_TEST_CONCURRENCY (JOV-16231).
 */
export const CI_CONTROL_NATIVE_COVERAGE_SCRIPT_TESTS = [
  'scripts/lib/__tests__/sentry-validation-observation.test.mjs',
  'scripts/lib/__tests__/native-queue-group-evidence.test.mjs',
  'scripts/lib/__tests__/native-queue-policy-evidence.test.mjs',
  'scripts/lib/__tests__/native-queue-eval.test.mjs',
  'scripts/lib/__tests__/native-queue-collector.test.mjs',
  'scripts/lib/__tests__/merge-queue-guard.test.mjs',
  'scripts/lib/__tests__/main-merge-queue-writer-guard.test.mjs',
  'scripts/lib/__tests__/merge-queue-intake.test.mjs',
  'scripts/lib/__tests__/merge-queue-batch-stats.test.mjs',
  'scripts/lib/__tests__/merge-group-batch-bisect.test.mjs',
  'scripts/lib/__tests__/pr-conflict-handler.test.mjs',
  'scripts/lib/__tests__/pr-conflict-event.test.mjs',
  'scripts/lib/__tests__/github-open-prs-rest.test.mjs',
  'scripts/lib/__tests__/github-merge-queue.test.mjs',
  'scripts/lib/__tests__/merge-group-admission.test.mjs',
  'scripts/lib/__tests__/merge-group-member-policy.test.mjs',
  'scripts/lib/__tests__/merge-group-size-bootstrap-contract.test.mjs',
  'scripts/lib/__tests__/merge-group-sibling-burn-contract.test.mjs',
  'scripts/lib/__tests__/merge-group-unit-setup-contract.test.mjs',
  'scripts/lib/__tests__/product-lane-classifier.test.mjs',
];

export function controlCoverageReportsDirectory(
  name,
  base = process.env.RUNNER_TEMP || tmpdir()
) {
  return `--coverage.reportsDirectory=${resolve(base, 'jovie-control-coverage', name)}`;
}

function nativeVitestArgs(files, reportsName, withCoverageIncludes) {
  const args = [
    'exec',
    'vitest',
    '--root',
    'scripts',
    '--config',
    'vitest.config.mts',
    'run',
    ...files.map(file => file.replace(/^scripts\//, '')),
  ];
  if (withCoverageIncludes) {
    args.push(
      '--coverage',
      // merge-queue-backend.mjs coverage moves with its peeled Vitest slot.
      '--coverage.include=lib/merge-group-admission.mjs',
      '--coverage.include=lib/merge-queue-guard.mjs',
      '--coverage.include=lib/native-queue-group-evidence.mjs',
      '--coverage.include=lib/native-queue-policy-evidence.mjs',
      '--coverage.include=lib/native-queue-eval.mjs',
      '--coverage.include=native-queue-eval.mjs',
      // run-affected-tests.mjs coverage moves with automation-verify (peeled).
      '--coverage.include=lib/git-base-ref.mjs',
      '--coverage.include=lib/github-open-prs-rest.mjs',
      '--coverage.include=lib/pr-conflict-event.mjs',
      '--coverage.include=lib/pr-conflict-handler.mjs',
      '--coverage.include=lib/product-lane-classifier.mjs',
      '--coverage.include=lib/sentry-validation-observation.mjs',
      '--coverage.thresholds.perFile=true',
      '--coverage.thresholds.lines=85',
      '--coverage.thresholds.branches=75',
      '--coverage.thresholds.functions=82',
      controlCoverageReportsDirectory(reportsName)
    );
  }
  return args;
}

/** @param {{ scriptTests: string[], ownerlessTest: string, ownerlessCoverageArgs: string[] }} input */
export function buildControlCoverageCommands({
  scriptTests,
  ownerlessTest,
  ownerlessCoverageArgs,
}) {
  const heavyExcluded = new Set([
    ownerlessTest,
    CI_CONTROL_PRODUCTION_LANE_RANGE_TEST,
    CI_CONTROL_MERGE_QUEUE_BACKEND_TEST,
    CI_CONTROL_GOLDEN_PATH_SOURCE_SCOPE_TEST,
    CI_CONTROL_GOLDEN_PATH_SOURCE_SCOPE_EDGES_TEST,
    ...CI_CONTROL_HEAVY_SCRIPT_TESTS,
    ...CI_CONTROL_NATIVE_DEDUPED_SCRIPT_TESTS,
  ]);
  const coveragePack = new Set(CI_CONTROL_NATIVE_COVERAGE_SCRIPT_TESTS);
  const residualFiles = [
    ...scriptTests,
    'scripts/lib/__tests__/ci-fast-merge-queue-compatibility.test.mjs',
  ].filter(file => !heavyExcluded.has(file));
  const nativeCoverageFiles = residualFiles.filter(file =>
    coveragePack.has(file)
  );
  // Keep four misc residual packs (STOP pack-count). Alphabetic cuts stay for
  // stable pack identity; prioritizeControlProofs schedules them by measured
  // #27465 duration (D ~17.7s → B ~11.3s → A ~5.5s → C ~5.0s) immediately
  // after concurrency-6 first-wave so the long residual is not stuck behind
  // peeled heavies (JOV-16231 / CI-98; STOP +1 concurrency).
  const nativeMiscFiles = residualFiles
    .filter(file => !coveragePack.has(file))
    .slice()
    .sort((left, right) => left.localeCompare(right));
  const nativeMiscCut1 = Math.ceil(nativeMiscFiles.length / 4);
  const nativeMiscCut2 = Math.ceil((2 * nativeMiscFiles.length) / 4);
  const nativeMiscCut3 = Math.ceil((3 * nativeMiscFiles.length) / 4);
  const nativeMiscPackA = nativeMiscFiles.slice(0, nativeMiscCut1);
  const nativeMiscPackB = nativeMiscFiles.slice(nativeMiscCut1, nativeMiscCut2);
  const nativeMiscPackC = nativeMiscFiles.slice(nativeMiscCut2, nativeMiscCut3);
  const nativeMiscPackD = nativeMiscFiles.slice(nativeMiscCut3);
  const automationVerifyCommand = [
    'pnpm',
    [
      'exec',
      'vitest',
      '--root',
      'scripts',
      '--config',
      'vitest.config.mts',
      'run',
      CI_CONTROL_AUTOMATION_VERIFY_TEST.replace(/^scripts\//, ''),
      '--coverage',
      '--coverage.include=run-affected-tests.mjs',
      '--coverage.thresholds.perFile=true',
      '--coverage.thresholds.lines=85',
      '--coverage.thresholds.branches=75',
      '--coverage.thresholds.functions=82',
      controlCoverageReportsDirectory('automation-verify'),
    ],
  ];
  const heavyCommands = CI_CONTROL_HEAVY_SCRIPT_TESTS.filter(
    file => file !== CI_CONTROL_AUTOMATION_VERIFY_TEST
  ).flatMap(file => {
    if (file === CI_CONTROL_WORKFLOW_CONTRACT_TEST) {
      return Array.from(
        { length: CI_CONTROL_WORKFLOW_CONTRACT_PACKS },
        (_, index) => [
          'pnpm',
          [
            'exec',
            'node',
            CI_CONTROL_WORKFLOW_CONTRACT_PACK_RUNNER,
            String(index + 1),
          ],
        ]
      );
    }
    return [
      [
        'pnpm',
        [
          'exec',
          'vitest',
          '--root',
          'scripts',
          '--config',
          'vitest.config.mts',
          'run',
          file.replace(/^scripts\//, ''),
        ],
      ],
    ];
  });
  const ownerlessCoverageArgsList = [
    'exec',
    'vitest',
    '--root',
    'scripts',
    '--config',
    'vitest.config.mts',
    'run',
    ownerlessTest.replace(/^scripts\//, ''),
    '--maxWorkers',
    '1',
    ...ownerlessCoverageArgs,
    controlCoverageReportsDirectory('ownerless-recovery'),
  ];
  const { mode } = readCiContext(process.env);
  const sourceProof = mode === 'pull_request' || mode === 'local';
  // residualFiles already owns some structural contracts (main runs the merge-queue
  // compatibility file in every mode), and automation-verify requires each file in
  // exactly one stage.
  const alreadyScheduled = new Set([...scriptTests, ...residualFiles]);
  const structuralTests = STRUCTURAL_CI_CONTRACTS.vitest.filter(
    file => !alreadyScheduled.has(file)
  );
  return [
    // Native coverage suite first so prioritizeControlProofs keeps it as the
    // lead control stage (observation-failure contracts pin stages[0]).
    ['pnpm', nativeVitestArgs(nativeCoverageFiles, 'native-queue', true)],
    // Misc pack identity stays A–D; leadRank promotes D→B→A→C residual band.
    ['pnpm', nativeVitestArgs(nativeMiscPackA, 'native-residual-a', false)],
    ['pnpm', nativeVitestArgs(nativeMiscPackB, 'native-residual-b', false)],
    ['pnpm', nativeVitestArgs(nativeMiscPackC, 'native-residual-c', false)],
    ['pnpm', nativeVitestArgs(nativeMiscPackD, 'native-residual-d', false)],
    ...(sourceProof && structuralTests.length
      ? [['pnpm', nativeVitestArgs(structuralTests, 'structural-ci', false)]]
      : []),
    ...(sourceProof
      ? [['node', ['--test', ...STRUCTURAL_CI_CONTRACTS.node]]]
      : []),
    automationVerifyCommand,
    ...heavyCommands,
    ['pnpm', ownerlessCoverageArgsList],
    [
      'pnpm',
      [
        'exec',
        'vitest',
        '--root',
        'scripts',
        '--config',
        'vitest.config.mts',
        'run',
        CI_CONTROL_PRODUCTION_LANE_RANGE_TEST.replace(/^scripts\//, ''),
        '--coverage',
        '--coverage.include=lib/production-lane-range.mjs',
        '--coverage.thresholds.perFile=true',
        '--coverage.thresholds.statements=75',
        '--coverage.thresholds.lines=75',
        '--coverage.thresholds.branches=70',
        '--coverage.thresholds.functions=90',
        controlCoverageReportsDirectory('production-lane-range'),
      ],
    ],
    [
      'pnpm',
      [
        'exec',
        'vitest',
        '--root',
        'scripts',
        '--config',
        'vitest.config.mts',
        'run',
        CI_CONTROL_MERGE_QUEUE_BACKEND_TEST.replace(/^scripts\//, ''),
        '--coverage',
        '--coverage.include=merge-queue-backend.mjs',
        '--coverage.thresholds.perFile=true',
        '--coverage.thresholds.lines=85',
        '--coverage.thresholds.branches=75',
        '--coverage.thresholds.functions=82',
        controlCoverageReportsDirectory('merge-queue-backend'),
      ],
    ],
    // Plain Vitest golden-path packs (was misc residual, no coverage includes).
    [
      'pnpm',
      [
        'exec',
        'vitest',
        '--root',
        'scripts',
        '--config',
        'vitest.config.mts',
        'run',
        CI_CONTROL_GOLDEN_PATH_SOURCE_SCOPE_TEST.replace(/^scripts\//, ''),
      ],
    ],
    [
      'pnpm',
      [
        'exec',
        'vitest',
        '--root',
        'scripts',
        '--config',
        'vitest.config.mts',
        'run',
        CI_CONTROL_GOLDEN_PATH_SOURCE_SCOPE_EDGES_TEST.replace(
          /^scripts\//,
          ''
        ),
      ],
    ],
  ];
}

export { CI_CONTROL_PROD_DEPLOY_PAUSED_TESTS } from './ci-control-prod-pause-tests.mjs';
