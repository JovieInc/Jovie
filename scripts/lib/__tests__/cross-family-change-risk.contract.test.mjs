import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyCrossFamilyChanges } from '../cross-family-change-risk.mjs';

const BASE = '262c4e67b710f27c4bd7c7ba4719266f5a49ff37';
const HEAD = '64bf2f68579600a9bb7f4eb071c10fbd66825959';
const row = (filename, additions, deletions, status = 'modified') => ({
  filename,
  additions,
  deletions,
  status,
});
const classify = (files, headSha = HEAD, baseSha = BASE) =>
  classifyCrossFamilyChanges(
    { baseSha, headSha, count: files.length, files },
    headSha
  );

const factoryFiles = [
  row('apps/web/data/marketing/factory/heroDecision.test.ts', 51, 3),
  row('apps/web/data/marketing/factory/heroDecision.ts', 80, 14),
  row('apps/web/scripts/marketing-factory/page-record.ts', 1, 1),
];
const factoryBase = '730e5a820e08efb525b7caba193bdbc61d7afc77';

test('holds the complete #30391 file list', () => {
  assert.equal(classify(factoryFiles, HEAD, factoryBase).sensitive, true);
});

for (const file of factoryFiles)
  test(`holds #30391 file alone: ${file.filename}`, () => {
    assert.equal(classify([file], HEAD, factoryBase).sensitive, true);
  });

/** @type {Array<[number, string, Array<ReturnType<typeof row>>]>} */
const everydayPulls = [
  [
    30212,
    '1758fd06cc61a868ff4306bf5f996d2a9a94c2ae',
    [
      row('apps/web/components/features/release/ActionDial.test.tsx', 17, 0),
      row('apps/web/components/features/release/ActionDial.tsx', 2, 2),
      row(
        'apps/web/components/features/release/ActionDial.wheel.test.tsx',
        44,
        1
      ),
      row(
        'apps/web/tests/e2e/storybook-smart-link-reachability.spec.ts',
        223,
        1
      ),
    ],
  ],
  [
    30375,
    '9344e2b6fef87e345637b09f9f9ad2c2f6708e84',
    [
      row('README.md', 1, 4),
      row('docs/screenshots/jovie-public-profile.jpg', 0, 0, 'removed'),
    ],
  ],
];
for (const [number, head, files] of everydayPulls) {
  test(`the full #${number} diff stays everyday`, () => {
    assert.equal(classify(files, head).reason, 'everyday');
  });
}

const screenTest = 'apps/web/components/features/release/ActionDial.test.tsx';
const screen = 'apps/web/components/features/release/ActionDial.tsx';
for (const [name, file] of Object.entries({
  'a deleted test': row(screenTest, 0, 17, 'removed'),
  'a rename out of a test': {
    ...row(screen, 5, 1, 'renamed'),
    previous_filename: screenTest,
  },
  'a rename into a test': {
    ...row(screenTest, 5, 1, 'renamed'),
    previous_filename: screen,
  },
  'a shrinking test': row(screenTest, 2, 3),
  'a test with missing additions': {
    filename: screenTest,
    deletions: 0,
    status: 'modified',
  },
  'a test with missing deletions': {
    filename: screenTest,
    additions: 2,
    status: 'modified',
  },
  'a test with string counts': row(screenTest, '2', 0),
  'a test with negative counts': row(screenTest, 2, -1),
  'a test with fractional counts': row(screenTest, 2, 0.5),
})) {
  test(`holds ${name}`, () => {
    assert.equal(classify([file]).sensitive, true);
  });
}

for (const file of [row(screenTest, 10, 0, 'added'), row(screenTest, 3, 2)])
  test(`keeps a ${file.status === 'added' ? 'new' : 'growing'} screen test everyday`, () => {
    assert.equal(classify([file]).reason, 'everyday');
  });

for (const filename of [
  'apps/web/components/guide/UiBASELINE.ts',
  'apps/web/components/guide/routeManifest.ts',
  'apps/web/components/guide/__snapshots__/Card.tsx.snap',
  'apps/web/components/guide/CardInlineSnapshotValues.ts',
  'apps/web/components/guide/RatchetTargets.ts',
  'apps/web/components/guide/allowed/UiAllowList.ts',
  'apps/web/components/guide/UiExemptions.ts',
  'apps/web/components/guide/Waivers/Card.ts',
  'apps/web/components/guide/uiBudget.ts',
  'apps/web/components/guide/UiRegistry/Card.ts',
  'apps/web/components/guide/.eslintrc.json',
  'apps/web/components/guide/tsconfig.test.json',
  'apps/web/components/guide/playwright.storybook.config.ts',
  'apps/web/components/guide/vite.config.ts',
  'apps/web/components/guide/.storybook/main.ts',
  'apps/web/components/guide/fixtures/card.ts',
  'apps/web/components/guide/Card.test-utils.tsx',
  'apps/web/components/guide/Card.mock.ts',
  'apps/web/components/guide/Card.setup.ts',
  'apps/web/tests/utils/fast-render.ts',
  'apps/web/tests/quarantine.json',
  'apps/web/components/features/release/ActionDial.cert.json',
  'apps/web/lib/a11y-gates/wcag-22-aa.ts',
  'apps/web/lib/ovie/generated/performance-invariants-v1.json',
  'docs/ACCESSIBILITY.md',
  'docs/design-system/drift-ledger.json',
  'docs/metrics/gates.JSONL',
  'docs/metrics/gates.ndjson',
  'docs/testing/web-user-story-ledger.csv',
  'docs/testing/gates.tsv',
  'docs/testing/gates.yml',
  'docs/testing/gates.yaml',
  'docs/testing/gates.toml',
  'docs/testing/required-checks.txt',
  'apps/web/components/guide/Card.gen.ts',
  'docs/.expected',
  'packages/ui/atoms/button-contract.ts',
  'packages/ui/theme/motion-policy.ts',
  'apps/web/data/marketing/pageContracts.ts',
  'apps/web/data/marketing/penContracts.ts',
  'apps/web/data/marketing/imageColorPolicy.ts',
  'apps/web/data/marketing/renderedCopyCoverage.ts',
  'apps/web/screenshot-catalog/verify.ts',
  'apps/web/components/guide/approvals/index.ts',
  '.claude/skills/review/SKILL.md',
  '.agents/skills/review/SKILL.md',
  'canon/SAMPLE.md',
  'docs/agents/sample.md',
  'apps/web/components/guide/AGENTS.md',
  'apps/web/components/guide/CLAUDE.md',
  'apps/web/components/guide/DESIGN.md',
  'apps/web/lib/ovie/acceptance.test.ts',
  'apps/web/lib/chat/attachment-policy.test.ts',
  'apps/web/constants/platforms.cjs',
  'apps/web/data/marketingShowcaseSpecCopy.ts',
  'apps/web/components/molecules/drawer/entityRailConfig.ts',
  'apps/web/lib/images/config.ts',
]) {
  test(`holds check input or test support: ${filename}`, () => {
    assert.equal(classify([row(filename, 5, 1)]).sensitive, true);
  });
}

for (const filename of [
  'apps/web/components/guide/CardContract.test.tsx',
  'apps/web/components/guide/CardReviewPolicy.spec.tsx',
  'apps/web/components/guide/Card.css',
  'apps/web/components/guide/Card.tsx',
  'apps/web/components/guide/CardCatalog.png',
  'docs/testing/coverage-guide.md',
]) {
  test(`ordinary edit remains everyday: ${filename}`, () => {
    assert.equal(classify([row(filename, 10, 1)]).reason, 'everyday');
  });
}
