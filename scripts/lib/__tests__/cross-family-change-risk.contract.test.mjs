import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyCrossFamilyChanges } from '../cross-family-change-risk.mjs';

const BASE = '262c4e67b710f27c4bd7c7ba4719266f5a49ff37';
const HEAD = '64bf2f68579600a9bb7f4eb071c10fbd66825959';
const row = (
  filename,
  additions,
  deletions,
  status = 'modified',
  patch = ''
) => ({
  filename,
  additions,
  deletions,
  status,
  patch,
});
const linePatch = (added, removed = 'const className = "old";') =>
  `@@ -1 +1 @@\n-${removed}\n+${added}`;
const cosmeticPatch = linePatch('const className = "new";');
const memberCall = (runner, member, args) => `${runner}.${member}(${args});`;
const growingTestPatch = (additions, deletions = 0) =>
  [
    `@@ -${deletions ? 1 : 0},${deletions} +1,${additions} @@`,
    ...Array.from(
      { length: deletions },
      (_, i) => `-import type { Old${i} } from './fixture';`
    ),
    ...Array.from({ length: additions }, () => '+// Adds test coverage.'),
  ].join('\n');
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
      row(
        'apps/web/components/features/release/ActionDial.test.tsx',
        17,
        0,
        'modified',
        growingTestPatch(17)
      ),
      row(
        'apps/web/components/features/release/ActionDial.tsx',
        2,
        2,
        'modified',
        [
          '@@ -243,7 +243,7 @@ export function ActionDial({',
          '           live.current.selectionHaptic();',
          '         }',
          '         if (',
          '-          !picker &&',
          '+          !(picker || releaseReel) &&',
          "           !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches",
          '         ) {',
          '           pulse();',
          '@@ -263,7 +263,7 @@ export function ActionDial({',
          '       engine.destroy();',
          '       engineRef.current = null;',
          '     };',
          '-  }, [count, reducedMotion, paint, pulse, picker, wrap]);',
          '+  }, [count, reducedMotion, paint, pulse, picker, releaseReel, wrap]);',
          ' ',
          '   useLayoutEffect(() => {',
          "     paint(positionRef.current, engineRef.current?.currentState ?? 'idle');",
        ].join('\n')
      ),
      row(
        'apps/web/components/features/release/ActionDial.wheel.test.tsx',
        44,
        1,
        'modified',
        growingTestPatch(44, 1)
      ),
      row(
        'apps/web/tests/e2e/storybook-smart-link-reachability.spec.ts',
        223,
        1,
        'modified',
        growingTestPatch(223, 1)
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

for (const file of [
  row(screenTest, 10, 0, 'added', growingTestPatch(10)),
  row(screenTest, 3, 2, 'modified', growingTestPatch(3, 2)),
])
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
  'apps/web/components/guide/CardCatalog.png',
  'docs/testing/coverage-guide.md',
]) {
  test(`ordinary edit remains everyday: ${filename}`, () => {
    assert.equal(
      classify([row(filename, 10, 1, 'modified', growingTestPatch(10, 1))])
        .reason,
      'everyday'
    );
  });
}

for (const filename of [
  'apps/web/constants/plans.ts',
  'apps/web/data/product-truth/public-access-flags.ts',
  'apps/web/hooks/useClerkSafe.tsx',
  'apps/web/components/molecules/UpgradeButton.tsx',
  'apps/web/components/atoms/InvisibleTurnstile.tsx',
  'apps/web/components/organisms/CookieBannerSection.tsx',
  'apps/web/components/organisms/CookieModal.tsx',
  'apps/web/components/organisms/CreateProfileDialog.tsx',
  'apps/web/components/organisms/PageAccountBoundary.tsx',
  'apps/web/components/features/tracking/JoviePixel.tsx',
  'apps/web/components/features/alerts/AlertGrowthLanding.tsx',
  'apps/web/components/marketing/MarketingOfferSummary.tsx',
  'apps/web/components/features/library/library-add-version-upload.ts',
  'apps/web/lib/images/validate-magic-bytes.ts',
  'apps/web/public/sw.js',
  'apps/web/components/guide/compile.ts',
  'apps/web/components/guide/index.html',
  'apps/web/components/guide/prepare.py',
  'apps/web/components/guide/ResetCAPTCHA.tsx',
  'apps/web/components/guide/PermissionFlags.tsx',
  'apps/web/components/guide/FlagPicker.tsx',
  'apps/web/components/guide/ProfileEditor.tsx',
  'apps/web/app/(marketing)/offers/page.tsx',
  'packages/ui/src/Providers.tsx',
  'apps/web/components/molecules/PaySelector.tsx',
  'apps/web/components/organisms/PaySection.tsx',
  'apps/web/components/organisms/PayPromo.tsx',
  'apps/web/components/features/pay/PayLanding.tsx',
  'apps/web/components/features/pay/EmptyStates.tsx',
  'apps/web/components/marketing/PaySheetPreview.tsx',
  'apps/web/components/marketing/artist-profile/ArtistProfileOutcomePay.tsx',
  'apps/web/app/(marketing)/pay/PayHero.tsx',
  'apps/web/components/guide/PayoutsCard.tsx',
  'apps/web/components/guide/TipsCard.tsx',
  'apps/web/components/guide/DonateCard.tsx',
  'apps/web/components/guide/DonationsCard.tsx',
  'apps/web/components/guide/RefundsCard.tsx',
  'apps/web/components/guide/InvoicesCard.tsx',
  'apps/web/components/guide/FeesCard.tsx',
  'apps/web/components/guide/UserButton.tsx',
  'apps/web/components/guide/ConnectorsCard.tsx',
  'apps/web/components/guide/FeedbackCard.tsx',
  'apps/web/components/guide/SurveyCard.tsx',
  'apps/web/components/guide/LibraryAssetShareCard.tsx',
]) {
  test(`allowlist holds ${filename}`, () => {
    assert.equal(
      classify([row(filename, 1, 1, 'modified', cosmeticPatch)]).sensitive,
      true
    );
  });
}

const marketingScreen = 'apps/web/components/marketing/LandingHero.tsx';
for (const [name, patch] of Object.entries({
  'a payment call': linePatch('void startPayment();'),
  'a changed amount': linePatch('const amount = 10;', 'const amount = 5;'),
  'a changed price': linePatch('const price = 10;', 'const price = 5;'),
  'a changed currency': linePatch(
    'const currency = "EUR";',
    'const currency = "USD";'
  ),
  'a pay call': linePatch('void pay();'),
  'payout data': linePatch('return payouts;'),
  'a donation call': linePatch('void donate();'),
  'donation data': linePatch('return donations;'),
  'refund data': linePatch('return refunds;'),
  'invoice data': linePatch('return invoices;'),
  'fee data': linePatch('return fees;'),
  'a sign-in call': linePatch('void signIn();'),
  'a customer-data fetch': linePatch('void fetch("/api/customers");'),
  'a cookie write': linePatch('document.cookie = "seen=1";'),
  'a server action': linePatch('"use server";'),
  'a removed auth call': linePatch('return null;', 'return useSession();'),
  'an environment variable': linePatch(
    'const mode = process.env.NEXT_PUBLIC_MODE;'
  ),
  'a browser storage call': linePatch('sessionStorage.setItem("seen", "1");'),
  'a tracking call': linePatch('trackEvent("shown");'),
  'a library import': linePatch('import Thing from "@/lib/thing";'),
  'a relative hook import': linePatch(
    'import { useThing } from "../../hooks/use-thing";'
  ),
  'a multiline API import':
    '@@ -1,3 +1,3 @@\n import {\n-  former,\n+  next,\n } from "@/app/api/example";',
  'a server-only import': linePatch('import "server-only";'),
  'a missing patch': '',
  'a cut-off patch': '@@ -1,2 +1,2 @@\n-previous\n+next',
})) {
  test(`screen with ${name} holds`, () => {
    assert.equal(
      classify([row(marketingScreen, 1, 1, 'modified', patch)]).sensitive,
      true
    );
  });
}

test('tooltip and display are not tip or pay tokens in paths or patches', () => {
  const filename = 'apps/web/components/guide/TooltipDisplay.tsx';
  const patch = linePatch(
    'return <Tooltip display="block" />;',
    'return <Tooltip display="inline" />;'
  );
  assert.equal(
    classify([row(filename, 1, 1, 'modified', patch)]).reason,
    'everyday'
  );
});

test('screen with fewer changed lines than GitHub counts holds', () => {
  assert.equal(
    classify([row(marketingScreen, 2, 1, 'modified', cosmeticPatch)]).sensitive,
    true
  );
});

for (const [name, file] of Object.entries({
  'skip swap': row(
    screenTest,
    1,
    1,
    'modified',
    linePatch(
      memberCall('it', 'skip', "'renders', check"),
      "it('renders', check);"
    )
  ),
  'assertion swap': row(
    screenTest,
    1,
    1,
    'modified',
    linePatch('expect(value).toBeTruthy();', 'expect(value).toBe(true);')
  ),
  'assertion removed despite a growing test': row(
    screenTest,
    2,
    1,
    'modified',
    '@@ -1 +1,2 @@\n-expect(value).toBe(true);\n+// explanatory comment\n+// unrelated comment'
  ),
  'missing patch': row(screenTest, 1, 0),
  'cut-off patch': row(
    screenTest,
    2,
    0,
    'modified',
    '@@ -0,0 +1,2 @@\n+// one line'
  ),
  'an import line also removing an assertion': row(
    screenTest,
    1,
    1,
    'modified',
    linePatch(
      "import { it } from 'vitest';",
      "import { it } from 'vitest'; expect(value).toBe(true);"
    )
  ),
})) {
  test(`ordinary test holds on ${name}`, () => {
    assert.equal(classify([file]).sensitive, true);
  });
}

for (const code of [
  memberCall('test', 'skip', '"case", check'),
  'test.skipIf(condition)("case", check);',
  'test.runIf(condition)("case", check);',
  memberCall('test', 'only', '"case", check'),
  'it.todo("case");',
  'test.fixme("case");',
  'test.fails("case", check);',
  ...['it', 'describe', 'test'].map(runner => `x${runner}("case", check);`),
  'test.retry(2);',
  'test.describe.configure({ retries: 2 });',
]) {
  for (const status of ['modified', 'added']) {
    test(`${status} ordinary test holds on ${code}`, () => {
      const patch = `@@ -0,0 +1 @@\n+${code}`;
      assert.equal(
        classify([row(screenTest, 1, 0, status, patch)]).sensitive,
        true
      );
    });
  }
}

test('import-only removals with ordinary test additions stay everyday', () => {
  const patch =
    "@@ -1,3 +1,3 @@\n import {\n-  former,\n+  next,\n } from 'vitest';";
  assert.equal(
    classify([row(screenTest, 1, 1, 'modified', patch)]).reason,
    'everyday'
  );
});

for (const filename of [
  marketingScreen,
  'apps/web/components/marketing/PublicProfilePreview.tsx',
  'apps/web/app/(home)/page.tsx',
  'apps/web/app/(marketing)/showcase/page.tsx',
  'apps/web/app/brand/page.tsx',
  'apps/web/app/demo/page.tsx',
  'apps/web/app/ui/page.tsx',
  'packages/ui/src/Card.tsx',
]) {
  test(`complete cosmetic patch stays everyday: ${filename}`, () => {
    assert.equal(
      classify([row(filename, 1, 1, 'modified', cosmeticPatch)]).reason,
      'everyday'
    );
  });
}
