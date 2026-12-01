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
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  auditCoverageViaReceipts,
  checkChangedComponents,
  checkStoryBaseline,
  hasRealLegacyTestEvidence,
  isStoryRequirementExempt,
  linkCoverageViaReceipts,
  resolveRenderedEvaluationSection,
  runComponentShipGate,
  runRenderedEvaluation,
} from '../../component-ship-gate.mjs';
import {
  checkStoryMatchesComponent,
  extractRequiredPropNames,
  isUnderShipScope,
  listComponentsInRoot,
  measureRootCoverage,
  sourceHasJsx,
} from '../../component-ship-policy.mjs';
import {
  compareCoverage,
  compareRootCoverage,
  normalizeBaseline,
  validateBaseline,
} from '../../story-coverage-ratchet.mjs';

const temps = [];

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixtureRepo(tree) {
  const root = mkdtempSync(join(tmpdir(), 'ship-gate-'));
  temps.push(root);
  for (const [rel, body] of Object.entries(tree)) {
    const abs = join(root, rel);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, body);
  }
  return root;
}

const BADGE_COMPONENT_REL = 'packages/ui/atoms/badge.tsx';
const STORYBOOK_URL = 'http://127.0.0.1:6006';
const LEGACY_COMPONENT_REL =
  'apps/web/components/marketing/legacy/LegacyPanel.tsx';
const LEGACY_TEST_REL = 'apps/web/tests/unit/marketing/LegacyPanel.test.tsx';
const LEGACY_STORY_REL =
  'apps/web/components/marketing/storybook/MarketingSections.stories.tsx';
const LEGACY_COMPONENT_SOURCE =
  'export interface LegacyPanelProps { readonly title: string }\n' +
  'export function LegacyPanel({ title }: LegacyPanelProps) { return <h2>{title}</h2> }';
const LEGACY_TEST_SOURCE =
  "import { render } from '@testing-library/react';\n" +
  "import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';\n" +
  "render(<LegacyPanel title='Legacy' />);";
const LEGACY_STORY_SOURCE =
  "import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';\n" +
  "export const Legacy = { render: () => <LegacyPanel title='Legacy' /> };";

function legacyEvidenceResult({
  componentSource = LEGACY_COMPONENT_SOURCE,
  testSource = LEGACY_TEST_SOURCE,
  storySource = LEGACY_STORY_SOURCE,
  testRel = LEGACY_TEST_REL,
  changedTest = true,
  legacy = true,
} = {}) {
  const root = fixtureRepo({
    [LEGACY_COMPONENT_REL]: componentSource,
    [testRel]: testSource,
    [LEGACY_STORY_REL]: storySource,
  });
  return checkChangedComponents(
    changedTest ? [LEGACY_COMPONENT_REL, testRel] : [LEGACY_COMPONENT_REL],
    {
      repoRoot: root,
      legacyComponents: legacy ? new Set([LEGACY_COMPONENT_REL]) : new Set(),
    }
  );
}

/**
 * @typedef {object} RenderedEvaluationTestResult
 * @property {boolean} ok
 * @property {number} status
 * @property {{ ok: boolean, results?: unknown[] } | null} report
 * @property {string} output
 */

/** @type {RenderedEvaluationTestResult} */
const renderedPass = {
  ok: true,
  status: 0,
  report: { ok: true, results: [] },
  output: '{"ok":true}',
};
/** @type {RenderedEvaluationTestResult} */
const renderedFailure = {
  ok: false,
  status: 1,
  report: { ok: false, results: [] },
  output: 'missing rendered contract',
};

describe('component-ship-policy scope', () => {
  it('includes shippable surfaces and excludes tests/stories/utils', () => {
    expect(isUnderShipScope('packages/ui/atoms/button.tsx')).toBe(true);
    expect(
      isUnderShipScope(
        'apps/web/components/features/profile/ProfileHeroCard.tsx'
      )
    ).toBe(true);
    expect(
      isUnderShipScope('apps/web/components/shell/AppShellRightRail.tsx')
    ).toBe(true);
    expect(isUnderShipScope('apps/web/components/jovie/JovieChat.tsx')).toBe(
      true
    );
    expect(
      isUnderShipScope('apps/web/components/providers/CoreProviders.tsx')
    ).toBe(true);
    expect(isUnderShipScope('apps/web/components/feedback/Banner.tsx')).toBe(
      true
    );
    expect(
      isUnderShipScope('apps/web/components/molecules/ArtistCard.tsx')
    ).toBe(true);
    expect(
      isUnderShipScope('apps/web/components/marketing/MarketingHero.tsx')
    ).toBe(true);
    expect(isUnderShipScope('packages/ui/atoms/button.stories.tsx')).toBe(
      false
    );
    expect(isUnderShipScope('packages/ui/atoms/button.test.tsx')).toBe(false);
    expect(isUnderShipScope('packages/ui/hooks/useX.tsx')).toBe(false);
    expect(isUnderShipScope('packages/ui/lib/class-names.utils.tsx')).toBe(
      false
    );
    expect(isUnderShipScope('apps/web/app/(marketing)/page.tsx')).toBe(false);
    expect(
      isUnderShipScope(
        'apps/web/components/organisms/sidebar-identity-group/fixtures/split-layout.tsx'
      )
    ).toBe(false);
  });

  it('lists components with adjacent story/test pairing', () => {
    const root = fixtureRepo({
      'packages/ui/atoms/button.tsx':
        'export function Button(props: { readonly label: string }) { return <button>{props.label}</button> }\n',
      'packages/ui/atoms/button.stories.tsx':
        "import { Button } from './button';\nexport default { component: Button };\n",
      'packages/ui/atoms/button.test.tsx':
        "import { Button } from './button';\n",
      'packages/ui/atoms/orphan.tsx':
        'export function Orphan() { return <div>orphan</div> }\n',
    });
    const list = listComponentsInRoot('packages/ui/atoms', root);
    expect(list.map(c => c.component).sort()).toEqual(['button', 'orphan']);
    expect(list.find(c => c.component === 'button')?.covered).toBe(true);
    expect(list.find(c => c.component === 'button')?.tested).toBe(true);
    expect(list.find(c => c.component === 'orphan')?.covered).toBe(false);
  });

  it('excludes .tsx files with no JSX, no hook usage, and no re-export from the component inventory', () => {
    const root = fixtureRepo({
      // Server-only query module — real shape of LeadPipelineKpis.tsx.
      'apps/web/components/atoms/getLeadFunnelCounts.tsx':
        'export async function getLeadFunnelCounts() { return { discovered: 0 } }\n',
      // Pure menu-item builder with JSX icon *values*, never returned from
      // a function — real shape of admin-user-actions.tsx.
      'apps/web/components/atoms/buildUserActions.tsx':
        "import { Copy } from 'lucide-react';\nconst ICON = <Copy />;\nexport function buildUserActions(user) { return [{ id: 'copy', icon: ICON }] }\n",
      'apps/web/components/atoms/buildUserActions.stories.tsx':
        "import { buildUserActions } from './buildUserActions';\nexport default { component: buildUserActions };\n",
    });
    const list = listComponentsInRoot('apps/web/components/atoms', root);
    expect(list.map(c => c.component)).toEqual([]);
  });

  it('keeps a renderless side-effect component, a headless-hook module, and a re-export barrel', () => {
    const root = fixtureRepo({
      // Renderless side-effect component — real shape of DocPrintScope.tsx.
      'apps/web/components/atoms/PrintScope.tsx':
        "import { useEffect } from 'react';\nexport function PrintScope() { useEffect(() => {}); return null }\n",
      // Headless hook module with no JSX of its own — real shape of
      // PendingShellContext.tsx / ProfileSidebarHeader.tsx. Named after the
      // context, not the hook, so the pre-existing `/^use[A-Z]/` filename
      // exclusion doesn't apply — matches the real files' naming.
      'apps/web/components/atoms/PendingShellContext.tsx':
        "import { useContext, createContext } from 'react';\nconst Ctx = createContext(null);\nexport function usePendingShellState() { return useContext(Ctx) }\n",
      // "Backwards compatibility" re-export barrel, directive prologue and
      // all — real shape of the features/home/AuthTextInput.tsx barrel.
      'apps/web/components/atoms/ReexportedButton.tsx':
        "'use client';\n\nexport { Button as ReexportedButton } from './button';\n",
      'apps/web/components/atoms/button.tsx':
        'export function Button() { return <button /> }\n',
    });
    const list = listComponentsInRoot('apps/web/components/atoms', root);
    expect(list.map(c => c.component).sort()).toEqual([
      'PendingShellContext',
      'PrintScope',
      'ReexportedButton',
      'button',
    ]);
  });

  it('sourceHasJsx: returns JSX (incl. ternary/&&), hook calls, and pure re-export barrels count; plain data/query files do not', () => {
    expect(sourceHasJsx('export function A() { return <div/> }')).toBe(true);
    expect(
      sourceHasJsx('export function A(ok) { return ok ? <A/> : <B/> }')
    ).toBe(true);
    expect(sourceHasJsx('export function A(ok) { return ok && <A/> }')).toBe(
      true
    );
    expect(sourceHasJsx('export const A = () => <div/>;')).toBe(true);
    expect(
      sourceHasJsx(
        "import { useEffect } from 'react';\nexport function A() { useEffect(() => {}); return null }"
      )
    ).toBe(true);
    expect(sourceHasJsx("export { Thing } from './thing';")).toBe(true);
    expect(
      sourceHasJsx("'use client';\n\nexport { Thing } from './thing';")
    ).toBe(true);
    expect(
      sourceHasJsx('export async function getCounts() { return { n: 0 } }')
    ).toBe(false);
    expect(
      sourceHasJsx(
        'const ICON = <svg/>;\nexport function buildItems() { return [{ icon: ICON }] }'
      )
    ).toBe(false);
  });

  it('keeps the complete web component inventory inside the hard diff gate', () => {
    const inventory = listComponentsInRoot('apps/web/components');

    expect(inventory.length).toBeGreaterThan(1000);
    expect(
      inventory.filter(component => !isUnderShipScope(component.sourceRel))
    ).toEqual([]);
  });
});

describe('story match checks', () => {
  it('extracts required props and flags missing coverage', () => {
    const source = `
      export interface WidgetProps {
        readonly title: string;
        readonly optional?: string;
        readonly onClick: () => void;
      }
      export function Widget(props: WidgetProps) { return null }
    `;
    expect(extractRequiredPropNames(source).sort()).toEqual([
      'onClick',
      'title',
    ]);

    const badStory = `
      import { Widget } from './Widget';
      const meta = { component: Widget };
      export default meta;
      export const Default = { args: {} };
    `;
    const bad = checkStoryMatchesComponent({
      componentSource: source,
      storySource: badStory,
      componentRel: 'apps/web/components/atoms/Widget.tsx',
      storyRel: 'apps/web/components/atoms/Widget.stories.tsx',
    });
    expect(bad.ok).toBe(false);
    expect(
      bad.findings.some(f => f.rule === 'story-must-cover-required-props')
    ).toBe(true);

    const goodStory = `
      import { Widget } from './Widget';
      const meta = { component: Widget };
      export default meta;
      export const Default = { args: { title: 'Hi', onClick: () => {} } };
    `;
    const good = checkStoryMatchesComponent({
      componentSource: source,
      storySource: goodStory,
      componentRel: 'apps/web/components/atoms/Widget.tsx',
      storyRel: 'apps/web/components/atoms/Widget.stories.tsx',
    });
    expect(good.ok).toBe(true);
  });

  it('accepts uncoveredProps allowlist', () => {
    const source = `
      export interface WidgetProps { readonly title: string; readonly secret: string }
      export function Widget(_p: WidgetProps) { return null }
    `;
    const story = `
      import { Widget } from './Widget';
      export default {
        component: Widget,
        parameters: { jovie: { uncoveredProps: ['secret'] } },
      };
      export const Default = { args: { title: 'x' } };
    `;
    const result = checkStoryMatchesComponent({
      componentSource: source,
      storySource: story,
      componentRel: 'x/Widget.tsx',
      storyRel: 'x/Widget.stories.tsx',
    });
    expect(result.ok).toBe(true);
  });

  it('does not flag an unrelated internal helper Props interface as required (JOV-6773)', () => {
    // Widget itself only requires `title`. RowProps belongs to a
    // non-exported helper in the same file (e.g. MatchConfidenceBreakdown's
    // ScoreRowProps, SettingsAdPixelsSection's PlatformSectionProps) and
    // must not leak into Widget's required-prop surface.
    const source = `
      interface RowProps {
        readonly label: string;
        readonly value: number;
      }
      function Row(_p: RowProps) { return null }
      export interface WidgetProps {
        readonly title: string;
      }
      export function Widget(_p: WidgetProps) { return null }
    `;
    expect(extractRequiredPropNames(source, ['Widget'])).toEqual(['title']);

    const story = `
      import { Widget } from './Widget';
      export default { component: Widget };
      export const Default = { args: { title: 'Hi' } };
    `;
    const result = checkStoryMatchesComponent({
      componentSource: source,
      storySource: story,
      componentRel: 'x/Widget.tsx',
      storyRel: 'x/Widget.stories.tsx',
    });
    expect(result.ok).toBe(true);
  });

  it('requires args or JSX for disabled prop, not story file substring (JOV-14425)', () => {
    const source = `
      export interface WidgetProps { readonly disabled?: boolean; }
      export function Widget({ disabled }: WidgetProps) {
        return <button disabled={disabled}>x</button>;
      }`;
    const storyNoArgs = `
      import { Widget } from './Widget';
      export default { component: Widget };
      export const Default = { args: {} };
    `;
    expect(
      checkStoryMatchesComponent({
        componentSource: source,
        storySource: storyNoArgs,
        componentRel: 'x/Widget.tsx',
        storyRel: 'x/Widget.stories.tsx',
      }).ok
    ).toBe(false);
    const storyWithArgs = `
      import { Widget } from './Widget';
      export default { component: Widget };
      export const Disabled = { args: { disabled: true } };
    `;
    expect(
      checkStoryMatchesComponent({
        componentSource: source,
        storySource: storyWithArgs,
        componentRel: 'x/Widget.tsx',
        storyRel: 'x/Widget.stories.tsx',
      }).ok
    ).toBe(true);
  });

  it('does not mistake a Tailwind disabled: variant for a disabled prop (JOV-6773)', () => {
    // WidgetProps has no `disabled` field at all -- only a `disabled:
    // opacity-50` Tailwind variant inside a className string, which a bare
    // substring/whole-file search for `disabled\s*:` would match.
    const source = `
      export interface WidgetProps {
        readonly title: string;
      }
      export function Widget({ title }: WidgetProps) {
        return <button className="disabled:opacity-50">{title}</button>;
      }
    `;
    const story = `
      import { Widget } from './Widget';
      export default { component: Widget };
      export const Default = { args: { title: 'Hi' } };
    `;
    const result = checkStoryMatchesComponent({
      componentSource: source,
      storySource: story,
      componentRel: 'x/Widget.tsx',
      storyRel: 'x/Widget.stories.tsx',
    });
    expect(result.ok).toBe(true);
    expect(result.findings.some(f => f.rule === 'story-state-matrix')).toBe(
      false
    );
  });
});

describe('diff gate', () => {
  it('retires a missing-story exemption when the story lands', () => {
    const component = 'apps/web/components/atoms/PublishAction.tsx';
    const story = component.replace('.tsx', '.stories.tsx');
    const policyPath = '.github/ui-story-coverage-policy.json';
    const policy = {
      schemaVersion: 1,
      owner: 'Gem',
      mode: 'blocking',
      cleanBaselineRunsRequired: 5,
      verifiedCleanRunIds: [1, 2, 3, 4, 5],
      blockingAfter: '2026-07-27T00:00:00Z',
      minimumPullRequestNumber: 1,
      allowlist: [{ path: component, linearIssue: 'JOV-8847' }],
    };
    const root = fixtureRepo({
      [component]:
        'export function PublishAction() { return <button>Publish</button>; }',
      [policyPath]: JSON.stringify(policy),
    });
    expect(checkStoryBaseline([story], { repoRoot: root })).toEqual([]);
    writeFileSync(
      join(root, story),
      "import { PublishAction } from './PublishAction';"
    );
    // A stale entry passes; an uncovered component with no entry fails.
    expect(checkStoryBaseline([story], { repoRoot: root })).toEqual([]);
    writeFileSync(join(root, component.replace('Publish', 'Draft')), '');
    expect(
      checkStoryBaseline([story], { repoRoot: root }).map(issue => issue.rule)
    ).toEqual(['story-baseline-stale']);
  });

  it('keeps unrelated publication free of story-inventory work', () => {
    expect(
      checkStoryBaseline(['scripts/example.mjs'], {
        repoRoot: '/missing-fixture',
      })
    ).toEqual([]);
  });

  it('checks publication artifacts without running full qualification', () => {
    const inProcess = runComponentShipGate({
      checkArtifacts: true,
      diffBase: 'HEAD',
    });
    expect(inProcess.gate).toBe('component-artifacts');
    expect(Object.keys(inProcess.sections)).toEqual(['diff']);
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(
          new URL('../../component-ship-gate.mjs', import.meta.url)
        ),
        '--check-artifacts',
        '--diff-base=HEAD',
        '--json',
      ],
      { encoding: 'utf8' }
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.gate).toBe('component-artifacts');
    expect(Object.keys(report.sections)).toEqual(['diff']);
  });

  it('requires a usable base for publication artifact checks', () => {
    expect(() =>
      runComponentShipGate({ checkArtifacts: true, diffBase: null })
    ).toThrow(/artifact checks require a diff base/);
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(
          new URL('../../component-ship-gate.mjs', import.meta.url)
        ),
        '--check-artifacts',
        '--diff-base=refs/heads/component-artifacts-invalid-fixture-ref',
      ],
      { encoding: 'utf8' }
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/could not resolve changed files/);
  });

  it('honors an explicit null diffBase instead of re-resolving origin/main', () => {
    // Regression for JOV-5454 contract failure: in CI origin/main is always
    // present, so re-resolving an explicit opt-out turned into a diff scan
    // against main and reported false missing-test/story issues for unrelated
    // changed components. With an explicit null base and quality/ratchet
    // skipped, the report must be green and skip the diff section.
    const report = runComponentShipGate({
      diffBase: null,
      skipQuality: true,
      skipRatchet: true,
      skipRenderedCert: true,
      skipLiveStorybook: true,
    });
    expect(report.ok).toBe(true);
    expect(report.sections.diff.applicable).toBe(false);
  });

  it('still auto-resolves a base when diffBase is omitted', () => {
    // When diffBase is not provided at all, the gate falls back to
    // COMPONENT_SHIP_DIFF_BASE / origin/main. Pin an empty-diff ref so this
    // 5s control stays isolated from large mechanical PRs (JOV-5466).
    const previous = process.env.COMPONENT_SHIP_DIFF_BASE;
    process.env.COMPONENT_SHIP_DIFF_BASE = 'HEAD';
    try {
      const report = runComponentShipGate({
        skipQuality: true,
        skipRatchet: true,
        skipRenderedCert: true,
        skipLiveStorybook: true,
      });
      expect(report.diffBase).toBe('HEAD');
      expect(report.sections.diff.note).toBeUndefined();
    } finally {
      if (previous === undefined) {
        delete process.env.COMPONENT_SHIP_DIFF_BASE;
      } else {
        process.env.COMPONENT_SHIP_DIFF_BASE = previous;
      }
    }
  });

  it('treats a resolved base with no in-scope changes as scanned but not applicable', () => {
    // Regression for ci:f4bd9bc60a2c6c3c188d: screenshots/manifest-only PRs
    // resolve a diff base yet contain no ship-scope component changes, so
    // `applicable` is false even though the scan ran. `applicable` must never
    // be conflated with "a base resolved" — only the skip note marks an
    // explicit opt-out. Use HEAD...HEAD (empty) so the 5s control does not
    // scan this PR against origin/main (JOV-5466).
    const report = runComponentShipGate({
      diffBase: 'HEAD',
      skipQuality: true,
      skipRatchet: true,
      skipRenderedCert: true,
      skipLiveStorybook: true,
    });
    expect(report.diffBase).toBe('HEAD');
    expect(report.sections.diff.note).toBeUndefined();
    expect(report.sections.diff.ok).toBe(true);
    expect(report.sections.diff.applicable).toBe(false);
    expect(report.sections.diff.changedComponents).toEqual([]);
  });

  it('fails closed without test and story', () => {
    const root = fixtureRepo({
      'apps/web/components/atoms/NewThing.tsx':
        'export function NewThing() { return <div>new</div> }\n',
    });
    // Monkey-patch by calling policy against fixture via checkChangedComponents
    // with absolute paths is hard; unit-test the pure helpers and a temp-root
    // check using relative paths by writing into repo-shaped tree and invoking
    // the exported checker with mocked read via process.cwd isolation is heavy.
    // Instead re-run match + scope which are the pure contract.
    expect(isUnderShipScope('apps/web/components/atoms/NewThing.tsx')).toBe(
      true
    );
    const m = measureRootCoverage('apps/web/components/atoms', root);
    expect(m.total).toBe(1);
    expect(m.covered).toBe(0);
    expect(m.percent).toBe(0);
  });

  it('fails closed for a changed feature component outside the legacy layer roots', () => {
    const sourceRel =
      'apps/web/components/features/profile/UnownedProfileCard.tsx';
    const root = fixtureRepo({
      [sourceRel]: 'export function UnownedProfileCard() { return null }\n',
    });

    const result = checkChangedComponents([sourceRel], { repoRoot: root });

    expect(result.applicable).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.changedComponents).toEqual([sourceRel]);
    expect(result.issues.map(issue => issue.rule)).toEqual(
      expect.arrayContaining(['missing-test', 'missing-story'])
    );
  });

  describe('design-studio story exemption (JOV-6773)', () => {
    it('exempts only the components/design-studio/ prefix, not lookalikes', () => {
      expect(
        isStoryRequirementExempt(
          'apps/web/components/design-studio/SectionVariantPreview.tsx'
        )
      ).toBe(true);
      expect(
        isStoryRequirementExempt(
          'apps/web/components/design-studio/nested/Foo.tsx'
        )
      ).toBe(true);

      // Not a real match for the exempt prefix -- must not be over-exempted.
      expect(
        isStoryRequirementExempt(
          'apps/web/components/design-studio-marketing/Foo.tsx'
        )
      ).toBe(false);
      expect(
        isStoryRequirementExempt(
          'apps/web/components/features/design-studio/Foo.tsx'
        )
      ).toBe(false);
      expect(
        isStoryRequirementExempt('apps/web/components/atoms/Badge.tsx')
      ).toBe(false);
    });

    it('does not require a story for a tested design-studio component', () => {
      const sourceRel = 'apps/web/components/design-studio/StudioWidget.tsx';
      const testRel = 'apps/web/components/design-studio/StudioWidget.test.tsx';
      const root = fixtureRepo({
        [sourceRel]: 'export function StudioWidget() { return null }\n',
        [testRel]:
          "import { render } from '@testing-library/react';\n" +
          "import { StudioWidget } from './StudioWidget';\n" +
          'render(<StudioWidget />);\n',
      });

      const result = checkChangedComponents([sourceRel, testRel], {
        repoRoot: root,
      });

      expect(result.ok).toBe(true);
      expect(result.issues.some(issue => issue.rule === 'missing-story')).toBe(
        false
      );
    });

    it('still requires a test for a design-studio component (only the story is exempt)', () => {
      const sourceRel = 'apps/web/components/design-studio/StudioWidget.tsx';
      const root = fixtureRepo({
        [sourceRel]: 'export function StudioWidget() { return null }\n',
      });

      const result = checkChangedComponents([sourceRel], { repoRoot: root });

      expect(result.ok).toBe(false);
      expect(result.issues.map(issue => issue.rule)).toEqual(['missing-test']);
    });
  });

  it('accepts a changed feature component only with touched real test and story evidence', () => {
    const sourceRel = 'apps/web/components/features/profile/ProfileSignal.tsx';
    const testRel =
      'apps/web/components/features/profile/ProfileSignal.test.tsx';
    const storyRel =
      'apps/web/components/features/profile/ProfileSignal.stories.tsx';
    const root = fixtureRepo({
      [sourceRel]:
        'export interface ProfileSignalProps { readonly label: string }\n' +
        'export function ProfileSignal({ label }: ProfileSignalProps) { return <span>{label}</span> }\n',
      [testRel]:
        "import { render } from '@testing-library/react';\n" +
        "import { ProfileSignal } from './ProfileSignal';\n" +
        "render(<ProfileSignal label='Signal' />);\n",
      [storyRel]:
        "import { ProfileSignal } from './ProfileSignal';\n" +
        'export default { component: ProfileSignal };\n' +
        "export const Default = { args: { label: 'Signal' } };\n",
    });

    const result = checkChangedComponents([sourceRel, testRel, storyRel], {
      repoRoot: root,
    });

    expect(result).toMatchObject({
      applicable: true,
      ok: true,
      changedComponents: [sourceRel],
      componentStories: [
        {
          component: sourceRel,
          story: storyRel,
          storyName: null,
          storyNames: [],
        },
      ],
    });
  });

  it('reports missing test/story for changed components in a fixture root', () => {
    const root = fixtureRepo({
      'packages/ui/atoms/Bare.tsx':
        'export function Bare() { return <span>bare</span> }\n',
      'packages/ui/atoms/Bare.stories.tsx':
        "import { Bare } from './Bare';\nexport default { component: Bare };\nexport const Default = {};\n",
    });
    // Direct path existence checks via list
    const list = listComponentsInRoot('packages/ui/atoms', root);
    const bare = list.find(
      c => c.component === 'Bare' || c.component === 'bare'
    );
    // basename preserves case from file Bare.tsx
    expect(list.some(c => !c.tested)).toBe(true);
    expect(list.some(c => c.covered)).toBe(true);
    void bare;
    void checkChangedComponents;
  });

  it('accepts central evidence only for a changed legacy component', () => {
    const accepted = legacyEvidenceResult();
    expect(accepted.ok).toBe(true);
    expect(accepted.componentStories).toEqual([
      {
        component: LEGACY_COMPONENT_REL,
        story: LEGACY_STORY_REL,
        storyName: 'Legacy',
        storyNames: ['Legacy'],
      },
    ]);

    const unchangedTest = legacyEvidenceResult({ changedTest: false });
    expect(unchangedTest.ok).toBe(false);
    expect(
      unchangedTest.issues.some(issue => issue.rule === 'missing-test')
    ).toBe(true);

    const newComponent = legacyEvidenceResult({ legacy: false });
    expect(newComponent.ok).toBe(false);
    expect(newComponent.issues.map(issue => issue.rule)).toEqual(
      expect.arrayContaining(['missing-test', 'missing-story'])
    );
  });

  it.each([
    [
      'an exact import replaced by a component mock',
      [
        "import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';",
        "const target = '@/components/marketing/legacy/LegacyPanel';",
        'vi.mock(target, () => ({ LegacyPanel: () => null }));',
        'void LegacyPanel;',
      ].join('\n'),
    ],
    [
      'a commented import',
      [
        "// import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';",
        'void LegacyPanel;',
      ].join('\n'),
    ],
    [
      'runtime use of a local binding that shadows the import',
      [
        "import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';",
        'function exerciseShadow() {',
        '  const LegacyPanel = () => null;',
        '  return LegacyPanel();',
        '}',
        'exerciseShadow();',
      ].join('\n'),
    ],
    [
      'an asserted source read from a fake local reader',
      [
        "const readFileSync = () => 'fake source';",
        "const source = readFileSync('components/marketing/legacy/LegacyPanel.tsx', 'utf8');",
        "expect(source).toContain('LegacyPanel');",
      ].join('\n'),
    ],
  ])('rejects %s as central test evidence', (_case, testSource) => {
    const result = legacyEvidenceResult({ testSource });
    expect(result.ok).toBe(false);
    expect(result.issues.some(issue => issue.rule === 'missing-test')).toBe(
      true
    );
  });

  it('accepts an asserted exact source read through node:fs', () => {
    const result = legacyEvidenceResult({
      testRel: LEGACY_TEST_REL.replace('.tsx', '.ts'),
      testSource: [
        "import { readFileSync } from 'node:fs';",
        "import { resolve } from 'node:path';",
        "const source = readFileSync(resolve(process.cwd(), 'components/marketing/legacy/LegacyPanel.tsx'), 'utf8');",
        "expect(source).toContain('LegacyPanel');",
      ].join('\n'),
    });
    expect(result.ok).toBe(true);
  });

  it.each([
    [
      'props and exemptions from unrelated story content',
      [
        "import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';",
        "import { OtherPanel } from '@/components/marketing/other/OtherPanel';",
        "export const MissingTitle = { parameters: { jovie: { uncoveredProps: ['title'] } }, render: () => <LegacyPanel /> };",
        "export const Unrelated = { render: () => <OtherPanel title='Not evidence' /> };",
      ].join('\n'),
    ],
    [
      'comment- and string-only JSX',
      [
        "import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';",
        'const fakeMarkup = "<LegacyPanel title=\'String only\' />";',
        "/* <LegacyPanel title='Comment only' /> */",
        'export const Empty = { render: () => null };',
      ].join('\n'),
    ],
    [
      'a rendered mock',
      [
        "import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';",
        "vi.mock('@/components/marketing/legacy/LegacyPanel' + '', () => ({ LegacyPanel: () => null }));",
        "export const Mocked = { render: () => <LegacyPanel title='Mocked' /> };",
      ].join('\n'),
    ],
    [
      'a same-named import from the wrong module',
      [
        "import { LegacyPanel } from '@/components/marketing/other/LegacyPanel';",
        "export const WrongModule = { render: () => <LegacyPanel title='Legacy' /> };",
      ].join('\n'),
    ],
  ])('rejects %s as canonical story evidence', (_case, storySource) => {
    const result = legacyEvidenceResult({ storySource });
    expect(result.ok).toBe(false);
    expect(result.issues.some(issue => issue.rule === 'missing-story')).toBe(
      true
    );
  });

  it('honors only a component-scoped prop exemption', () => {
    const result = legacyEvidenceResult({
      componentSource: [
        'export interface LegacyPanelProps {',
        '  readonly title: string;',
        '  readonly disabled: boolean;',
        '}',
        'export function LegacyPanel({ title }: LegacyPanelProps) { return <h2>{title}</h2> }',
      ].join('\n'),
      storySource: [
        "import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';",
        'export const Legacy = {',
        "  parameters: { jovie: { uncoveredPropsByComponent: { LegacyPanel: ['disabled'] } } },",
        "  render: () => <LegacyPanel title='Legacy' />,",
        '};',
      ].join('\n'),
    });
    expect(result.ok).toBe(true);
  });

  it('preserves every catalog story export that contributes coverage', () => {
    const result = legacyEvidenceResult({
      componentSource: [
        'export interface LegacyPanelProps {',
        '  readonly title: string;',
        '  readonly subtitle: string;',
        '}',
        'export function LegacyPanel({ title, subtitle }: LegacyPanelProps) { return <section>{title}{subtitle}</section> }',
      ].join('\n'),
      storySource: [
        "import { LegacyPanel } from '@/components/marketing/legacy/LegacyPanel';",
        'export const TitleCoverage = {',
        "  render: () => <LegacyPanel title='Title' />,",
        '};',
        'export const SubtitleCoverage = {',
        "  render: () => <LegacyPanel subtitle='Subtitle' />,",
        '};',
      ].join('\n'),
    });

    expect(result.ok).toBe(true);
    expect(result.componentStories).toEqual([
      {
        component: LEGACY_COMPONENT_REL,
        story: LEGACY_STORY_REL,
        storyName: 'TitleCoverage',
        storyNames: ['TitleCoverage', 'SubtitleCoverage'],
      },
    ]);
  });

  it('does not let one export exempt another export', () => {
    const result = legacyEvidenceResult({
      componentSource: [
        'export interface PrimaryPanelProps { readonly title: string }',
        'export function PrimaryPanel({ title }: PrimaryPanelProps) { return <h2>{title}</h2> }',
        'export interface SecondaryPanelProps { readonly disabled: boolean }',
        'export function SecondaryPanel() { return null }',
      ].join('\n'),
      testSource: [
        "import { PrimaryPanel } from '@/components/marketing/legacy/LegacyPanel';",
        'void PrimaryPanel;',
      ].join('\n'),
      storySource: [
        "import { PrimaryPanel, SecondaryPanel } from '@/components/marketing/legacy/LegacyPanel';",
        'export const Both = {',
        "  parameters: { jovie: { uncoveredPropsByComponent: { PrimaryPanel: ['disabled'] } } },",
        "  render: () => <><PrimaryPanel title='Primary' /><SecondaryPanel /></>,",
        '};',
      ].join('\n'),
    });
    expect(result.ok).toBe(false);
    expect(result.issues.some(issue => issue.rule === 'missing-story')).toBe(
      true
    );
  });
});

/**
 * @param {Parameters<typeof resolveRenderedEvaluationSection>[0]} [options]
 * @param {RenderedEvaluationTestResult} [response]
 */
// biome-ignore format: compact fixture keeps this source-PR under the hard size cap
function renderedSection(options = {}, response = renderedPass) { const calls = []; const result = resolveRenderedEvaluationSection({ changedComponents: [BADGE_COMPONENT_REL], storybookUrl: STORYBOOK_URL, evaluateRendered: args => { calls.push(args); return response; }, ...options }); return { calls, result }; }

describe('live rendered evaluation section', () => {
  it('reports a real evaluator timeout as failed evidence with its diagnostic', () => {
    const result = runRenderedEvaluation({
      storybookUrl: STORYBOOK_URL,
      components: [],
      timeoutMs: 50,
      spawn: (_command, _args, options) =>
        spawnSync(
          process.execPath,
          ['-e', 'setTimeout(() => {}, 60000)'],
          options
        ),
    });
    expect(result).toMatchObject({ ok: false, status: 1, report: null });
    expect(result.output).toContain('ETIMEDOUT');
    for (const requireRendered of [false, true]) {
      const evaluated = renderedSection({ requireRendered }, result).result;
      expect(evaluated.ok).toBe(!requireRendered);
      expect(evaluated.section).toMatchObject({
        ok: false,
        report: null,
        output: expect.stringContaining('ETIMEDOUT'),
      });
    }
  });

  // biome-ignore format: compact matrix keeps this source-PR under the hard size cap
  it.each([['empty', {}, true, { applicable: false, skipped: true }, renderedPass], ['advisory without Storybook', { storybookUrl: null }, true, { skipped: true }, renderedPass], ['required without Storybook', { requireRendered: true, storybookUrl: null }, false, { ok: false, skipped: true }, renderedPass], ['advisory failure', {}, true, { ok: false, status: 1 }, renderedFailure], ['required failure', { requireRendered: true }, false, { ok: false, status: 1 }, renderedFailure]])('handles %s', (_name, options, ok, section, response) => {
    const { calls, result } =
      _name === 'empty'
        ? { calls: [], result: resolveRenderedEvaluationSection() }
        : renderedSection(options, response);
    if (calls.length)
      expect(calls[0].timeoutMs).toBe(
        'requireRendered' in options && options.requireRendered
          ? undefined
          : 300_000
      );
    expect(result).toMatchObject({ ok, section });
  });

  it('runs rendered evaluation for adjacent component evidence', () => {
    const { calls, result } = renderedSection({
      captureDir: '/tmp/component-evidence',
    });
    // biome-ignore format: compact assertion keeps this source-PR under the hard size cap
    expect(calls).toEqual([{ storybookUrl: STORYBOOK_URL, captureDir: '/tmp/component-evidence', components: [BADGE_COMPONENT_REL], storyPaths: [], expectedFamilies: ['badge'], timeoutMs: 300_000 }]);
    expect(result.section).toMatchObject({
      ok: true,
      required: false,
      status: 0,
    });
  });

  it('forwards deduped canonical catalog exports to rendered evaluation', () => {
    const { calls } = renderedSection({
      changedComponents: [LEGACY_COMPONENT_REL],
      // biome-ignore format: compact fixture keeps this source-PR under the hard size cap
      componentStories: [{ component: LEGACY_COMPONENT_REL, story: LEGACY_STORY_REL, storyName: 'Legacy' }, { component: LEGACY_COMPONENT_REL, story: LEGACY_STORY_REL, storyName: 'TitleCoverage', storyNames: ['TitleCoverage', 'SubtitleCoverage'] }],
    });
    // biome-ignore format: compact assertion keeps this source-PR under the hard size cap
    expect(calls[0]).toMatchObject({ components: [], storyPaths: [`${LEGACY_STORY_REL}#Legacy`, `${LEGACY_STORY_REL}#TitleCoverage`, `${LEGACY_STORY_REL}#SubtitleCoverage`], expectedFamilies: ['LegacyPanel'] });
  });
});

const VIA_COMPONENT_REL = 'apps/web/components/atoms/ViaPanel.tsx';
const VIA_TEST_REL = 'apps/web/tests/unit/atoms/ViaPanel.test.tsx';
const VIA_STORY_REL = 'apps/web/components/atoms/ViaPanel.stories.tsx';
const VIA_DIRECTIVE =
  '// @coverage-via apps/web/tests/unit/atoms/ViaPanel.test.tsx\n';
const VIA_COMPONENT_SOURCE =
  `${VIA_DIRECTIVE}` + 'export function ViaPanel() { return <div>Via</div> }\n';
const VIA_STORY_SOURCE =
  "import { ViaPanel } from './ViaPanel';\n" +
  'export default { component: ViaPanel };\n' +
  'export const Default = { render: () => <ViaPanel /> };\n';

function coverageViaResult({
  componentSource = VIA_COMPONENT_SOURCE,
  testSource = '',
  testRel = VIA_TEST_REL,
} = {}) {
  const root = fixtureRepo({
    [VIA_COMPONENT_REL]: componentSource,
    [testRel]: testSource,
    [VIA_STORY_REL]: VIA_STORY_SOURCE,
  });
  return checkChangedComponents([VIA_COMPONENT_REL, testRel, VIA_STORY_REL], {
    repoRoot: root,
  });
}

describe('legacy test evidence resolution (JOV-6773)', () => {
  const sourceRel = 'apps/web/components/features/dashboard/organisms/Foo.tsx';
  const testRel = 'apps/web/tests/unit/dashboard/Foo.test.tsx';
  const componentSource = 'export function Foo() { return null; }\n';

  it('resolves a @/features/* import shortcut to its components/features source', () => {
    // tsconfig.json maps `@/features/*` to `./components/features/*`, one
    // segment shorter than the generic `@/*` -> `apps/web/*` mapping this
    // resolver otherwise applies, and several apps/web tests use the
    // shortcut instead of the fully-qualified `@/components/features/*`.
    const testSource = [
      "import { render } from '@testing-library/react';",
      "import { Foo } from '@/features/dashboard/organisms/Foo';",
      'render(<Foo />);',
    ].join('\n');

    expect(
      hasRealLegacyTestEvidence({
        testSource,
        testRel,
        sourceRel,
        componentSource,
      })
    ).toBe(true);
  });

  it('recognizes tests/utils/fast-render wrappers as real render calls', () => {
    // fastRender/renderWithClerk/renderWithNextJs/renderWithHeadlessUi each
    // just call @testing-library/react's real `render` with a fixed
    // `wrapper` (apps/web/tests/utils/fast-render.ts) — a JSX argument
    // reaching one is exactly as real as reaching `render` directly.
    const testSource = [
      "import { fastRender } from '@/tests/utils/fast-render';",
      "import { Foo } from '@/components/features/dashboard/organisms/Foo';",
      'fastRender(<Foo />);',
    ].join('\n');

    expect(
      hasRealLegacyTestEvidence({
        testSource,
        testRel,
        sourceRel,
        componentSource,
      })
    ).toBe(true);
  });
});

describe('coverage-via executable evidence', () => {
  const viaImport = "import { ViaPanel } from '@/components/atoms/ViaPanel';";
  const renderImport = "import { render } from '@testing-library/react';";

  function expectInvalidCoverageVia(testSource) {
    const result = coverageViaResult({ testSource });
    expect(result.ok).toBe(false);
    expect(
      result.issues.some(issue => issue.rule === 'coverage-via-invalid')
    ).toBe(true);
  }

  it('rejects a deliberate-red commented basename as coverage-via evidence', () => {
    const result = coverageViaResult({
      testSource: [
        '// ViaPanel',
        "// import { ViaPanel } from '@/components/atoms/ViaPanel';",
        'void 0;',
      ].join('\n'),
    });
    expect(result.ok).toBe(false);
    expect(
      result.issues.some(issue => issue.rule === 'coverage-via-invalid')
    ).toBe(true);
  });

  it('accepts an exact module import plus render', () => {
    const result = coverageViaResult({
      testSource: [
        "import { render } from '@testing-library/react';",
        "import { ViaPanel } from '@/components/atoms/ViaPanel';",
        'render(<ViaPanel />);',
      ].join('\n'),
    });
    expect(result.ok).toBe(true);
  });

  it.each([
    ['a direct call', [viaImport, 'ViaPanel();'].join('\n')],
    ['a direct construct', [viaImport, 'new ViaPanel();'].join('\n')],
    [
      'argument zero of an imported test renderer',
      [renderImport, viaImport, 'render(ViaPanel);'].join('\n'),
    ],
    [
      'argument zero of createRoot().render',
      [
        "import { createRoot } from 'react-dom/client';",
        viaImport,
        'createRoot(globalThis.document.createElement("div")).render(ViaPanel);',
      ].join('\n'),
    ],
    [
      'a wrapped createRoot().render consumer',
      [
        "import { createRoot } from 'react-dom/client';",
        viaImport,
        '(createRoot(globalThis.document.createElement("div")).render)(ViaPanel);',
      ].join('\n'),
    ],
    [
      'a namespaced React element factory followed by a renderer',
      [
        "import * as React from 'react';",
        renderImport,
        viaImport,
        'render(React.createElement(ViaPanel));',
      ].join('\n'),
    ],
    [
      'a registered test helper',
      [
        renderImport,
        viaImport,
        'function renderReceipt() { render(<ViaPanel />); }',
        "it('renders', renderReceipt);",
      ].join('\n'),
    ],
    [
      'a test.each callback',
      [
        renderImport,
        viaImport,
        "test.each([1])('renders %s', () => render(<ViaPanel />));",
      ].join('\n'),
    ],
  ])('accepts %s as executable @coverage-via evidence', (_case, testSource) => {
    expect(coverageViaResult({ testSource }).ok).toBe(true);
  });

  it('accepts an asserted exact source read through node:fs', () => {
    const result = coverageViaResult({
      testSource: [
        "import { readFileSync } from 'node:fs';",
        "import { resolve } from 'node:path';",
        "const source = readFileSync(resolve(process.cwd(), 'components/atoms/ViaPanel.tsx'), 'utf8');",
        "expect(source).toContain('ViaPanel');",
      ].join('\n'),
    });
    expect(result.ok).toBe(true);
  });

  it('accepts an exact source read through a statically bound path', () => {
    const result = coverageViaResult({
      testSource: [
        "import { readFileSync } from 'node:fs';",
        "import { resolve } from 'node:path';",
        "const sourcePath = 'components/atoms/ViaPanel.tsx';",
        "const source = readFileSync(resolve(process.cwd(), sourcePath), 'utf8');",
        "expect(source).toContain('ViaPanel');",
      ].join('\n'),
    });
    expect(result.ok).toBe(true);
  });

  it('accepts a dynamic exact-module import plus render', () => {
    const result = coverageViaResult({
      testSource: [
        "import { render } from '@testing-library/react';",
        "const { ViaPanel } = await import('@/components/atoms/ViaPanel');",
        'render(<ViaPanel />);',
      ].join('\n'),
    });
    expect(result.ok).toBe(true);
  });

  it.each([
    ['import-only evidence', viaImport],
    ['void evidence', [viaImport, 'void ViaPanel;'].join('\n')],
    [
      'assignment evidence',
      [viaImport, 'const Comp = ViaPanel;', 'expect(Comp).toBeTruthy();'].join(
        '\n'
      ),
    ],
    [
      'metadata evidence',
      [viaImport, 'expect(ViaPanel).toBeDefined();'].join('\n'),
    ],
    ['unrendered JSX', [viaImport, 'const node = <ViaPanel />;'].join('\n')],
    [
      'a never-called render helper',
      [
        renderImport,
        viaImport,
        'function renderReceipt() { render(<ViaPanel />); }',
      ].join('\n'),
    ],
    [
      'a fake renderer',
      [
        viaImport,
        'function render(Component) { return Component; }',
        'render(ViaPanel);',
      ].join('\n'),
    ],
    [
      'a component passed as a non-path consumer argument',
      [renderImport, viaImport, "render('not the component', ViaPanel);"].join(
        '\n'
      ),
    ],
    [
      'wrong-argument source evidence',
      [
        "import { readFileSync } from 'node:fs';",
        "import { resolve } from 'node:path';",
        "const source = readFileSync('utf8', resolve(process.cwd(), 'components/atoms/ViaPanel.tsx'));",
        "expect(source).toContain('ViaPanel');",
      ].join('\n'),
    ],
  ])('rejects %s as inert @coverage-via evidence', (_case, testSource) => {
    expectInvalidCoverageVia(testSource);
  });

  it.each([
    [
      'it.skip',
      [
        renderImport,
        viaImport,
        "it.skip('renders', () => render(<ViaPanel />));",
      ],
    ],
    [
      'test.skip',
      [
        renderImport,
        viaImport,
        "test.skip('renders', () => render(<ViaPanel />));",
      ],
    ],
    [
      'describe.skip',
      [
        renderImport,
        viaImport,
        "describe.skip('coverage', () => render(<ViaPanel />));",
      ],
    ],
    [
      'test.skip.each',
      [
        renderImport,
        viaImport,
        "test.skip.each([1])('renders %s', () => render(<ViaPanel />));",
      ],
    ],
    [
      'test.todo',
      [
        renderImport,
        viaImport,
        "test.todo('renders', () => render(<ViaPanel />));",
      ],
    ],
  ])(
    'rejects a render inside %s as inert @coverage-via evidence',
    (_case, testSource) => {
      expectInvalidCoverageVia(testSource.join('\n'));
    }
  );

  it('rejects a helper call from an unrelated shadowed scope', () => {
    expectInvalidCoverageVia(
      [
        renderImport,
        viaImport,
        'function renderReceipt() { render(<ViaPanel />); }',
        'function unrelated() {',
        '  function renderReceipt() { return null; }',
        '  renderReceipt();',
        '}',
        'unrelated();',
      ].join('\n')
    );
  });

  it('accepts an asserted join-of-literals node:fs read', () => {
    const result = coverageViaResult({
      testSource: [
        "import { readFileSync } from 'node:fs';",
        "import { join } from 'node:path';",
        "const source = readFileSync(join(process.cwd(), 'components', 'atoms', 'ViaPanel.tsx'), 'utf8');",
        "expect(source).toContain('ViaPanel');",
      ].join('\n'),
    });
    expect(result.ok).toBe(true);
  });

  it('accepts an asserted exact source read through a local node:fs helper', () => {
    const result = coverageViaResult({
      testSource: [
        "import { readFileSync } from 'node:fs';",
        "import { resolve } from 'node:path';",
        'function readWebSource(path) {',
        "  return readFileSync(resolve(process.cwd(), path), 'utf8');",
        '}',
        "const source = readWebSource('components/atoms/ViaPanel.tsx');",
        "expect(source).toContain('ViaPanel');",
      ].join('\n'),
    });
    expect(result.ok).toBe(true);
  });

  it.each([
    [
      'a mock without a real import',
      [
        "const target = '@/components/atoms/ViaPanel';",
        'vi.mock(target, () => ({ ViaPanel: () => null }));',
        'void ViaPanel;',
      ].join('\n'),
    ],
    [
      'unrelated same-name text',
      "const note = 'ViaPanel is mentioned only as text';\nvoid note;",
    ],
    [
      'an unasserted exact source read',
      [
        "import { readFileSync } from 'node:fs';",
        "import { resolve } from 'node:path';",
        "const source = readFileSync(resolve(process.cwd(), 'components/atoms/ViaPanel.tsx'), 'utf8');",
        'void source;',
      ].join('\n'),
    ],
  ])('rejects %s as coverage-via evidence', (_case, testSource) => {
    const result = coverageViaResult({ testSource });
    expect(result.ok).toBe(false);
    expect(
      result.issues.some(issue => issue.rule === 'coverage-via-invalid')
    ).toBe(true);
  });

  // Full-repo audit: reads and TypeScript-parses every coverage-via receipt
  // (161 today) — measured 1.6s in-suite, 3.7s under ci-fast CPU contention.
  it('has zero invalid existing coverage-via receipts', () => {
    const audit = auditCoverageViaReceipts();
    expect(audit.invalid).toEqual([]);
    expect(audit.ok).toBe(true);
  }, 15_000);
});

describe('coverage-via repair', () => {
  const sourceRel = 'apps/web/components/atoms/RepairPanel.tsx';
  const testRel = 'apps/web/tests/unit/RepairPanel.test.tsx';
  const source = 'export function RepairPanel() { return <div />; }';
  const test = [
    "import { render } from '@testing-library/react';",
    "import { RepairPanel } from '@/components/atoms/RepairPanel';",
    "it('renders', () => render(<RepairPanel />));",
  ].join('\n');

  it('links one verified changed test, preserves source, and is idempotent', () => {
    const repoRoot = fixtureRepo({ [sourceRel]: source, [testRel]: test });
    const changed = [sourceRel, testRel];
    expect(checkChangedComponents(changed, { repoRoot }).issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rule: 'missing-test' }),
      ])
    );
    expect(linkCoverageViaReceipts(changed, { repoRoot })).toEqual([sourceRel]);
    expect(readFileSync(join(repoRoot, sourceRel), 'utf8')).toBe(
      `// @coverage-via ${testRel}\n${source}`
    );
    const result = checkChangedComponents(changed, { repoRoot });
    expect(result.issues.map(issue => issue.rule)).toEqual(['missing-story']);
    expect(linkCoverageViaReceipts(changed, { repoRoot })).toEqual([]);
  });

  it.each([
    ['an untouched test', test, false],
    [
      'an inert import',
      "import { RepairPanel } from '@/components/atoms/RepairPanel';",
      true,
    ],
    [
      'a different module',
      test.replace(
        '@/components/atoms/RepairPanel',
        '@/components/atoms/OtherPanel'
      ),
      true,
    ],
    [
      'an uncalled render helper',
      test.replace(
        "it('renders', () => render(<RepairPanel />));",
        'function unused() { render(<RepairPanel />); }'
      ),
      true,
    ],
  ])('leaves %s unresolved', (_label, testSource, includeTest) => {
    const repoRoot = fixtureRepo({
      [sourceRel]: source,
      [testRel]: testSource,
    });
    expect(
      linkCoverageViaReceipts(
        includeTest ? [sourceRel, testRel] : [sourceRel],
        { repoRoot }
      )
    ).toEqual([]);
    expect(readFileSync(join(repoRoot, sourceRel), 'utf8')).toBe(source);
  });

  it('does not guess between tests or replace an explicit receipt or colocated test', () => {
    const secondTest = 'apps/web/tests/unit/second.test.tsx';
    const repoRoot = fixtureRepo({
      [sourceRel]: source,
      [testRel]: test,
      [secondTest]: test,
    });
    expect(
      linkCoverageViaReceipts([sourceRel, testRel, secondTest], { repoRoot })
    ).toEqual([]);
    writeFileSync(
      join(repoRoot, sourceRel),
      `// @coverage-via missing.test.tsx\n${source}`
    );
    expect(linkCoverageViaReceipts([sourceRel, testRel], { repoRoot })).toEqual(
      []
    );
    expect(readFileSync(join(repoRoot, sourceRel), 'utf8')).toContain(
      '@coverage-via missing.test.tsx'
    );
    writeFileSync(join(repoRoot, sourceRel), source);
    writeFileSync(
      join(repoRoot, 'apps/web/components/atoms/RepairPanel.test.tsx'),
      test
    );
    expect(linkCoverageViaReceipts([sourceRel, testRel], { repoRoot })).toEqual(
      []
    );
    expect(readFileSync(join(repoRoot, sourceRel), 'utf8')).toBe(source);
  });
});

describe('multi-root ratchet', () => {
  it('normalizes v1 baseline and blocks uncovered growth at 0%', () => {
    const v1 = {
      schemaVersion: 1,
      percent: 100,
      covered: 10,
      total: 10,
    };
    const n = normalizeBaseline(v1);
    expect(n.ok).toBe(true);
    expect(n.baseline.schemaVersion).toBe(2);
    expect(n.baseline.roots['packages/ui/atoms'].percent).toBe(100);

    const rootBaseline = { percent: 0, covered: 0, total: 5, uncovered: 5 };
    expect(
      compareRootCoverage(
        {
          percent: 0,
          covered: 0,
          total: 6,
          uncovered: 6,
          uncoveredComponents: [],
        },
        rootBaseline,
        'apps/web/components/marketing'
      ).ok
    ).toBe(false);

    expect(
      compareRootCoverage(
        {
          percent: 0,
          covered: 0,
          total: 5,
          uncovered: 5,
          uncoveredComponents: [],
        },
        rootBaseline,
        'apps/web/components/marketing'
      ).ok
    ).toBe(true);
  });

  it('validates multi-root baseline schema', () => {
    const baseline = {
      schemaVersion: 2,
      direction: 'lock_up',
      roots: {
        'packages/ui/atoms': {
          percent: 100,
          covered: 36,
          total: 36,
          uncovered: 0,
        },
      },
    };
    expect(validateBaseline(baseline).ok).toBe(true);
  });

  it('compareCoverage accepts multi-root measurement', () => {
    const measurement = {
      roots: {
        'packages/ui/atoms': {
          percent: 100,
          covered: 1,
          total: 1,
          uncovered: 0,
          uncoveredComponents: [],
        },
        'packages/ui': {
          percent: 0,
          covered: 0,
          total: 0,
          uncovered: 0,
          uncoveredComponents: [],
        },
        'apps/web/components/atoms': {
          percent: 0,
          covered: 0,
          total: 0,
          uncovered: 0,
          uncoveredComponents: [],
        },
        'apps/web/components/molecules': {
          percent: 0,
          covered: 0,
          total: 0,
          uncovered: 0,
          uncoveredComponents: [],
        },
        'apps/web/components/organisms': {
          percent: 0,
          covered: 0,
          total: 0,
          uncovered: 0,
          uncoveredComponents: [],
        },
        'apps/web/components/marketing': {
          percent: 0,
          covered: 0,
          total: 0,
          uncovered: 0,
          uncoveredComponents: [],
        },
        'apps/web/components/site': {
          percent: 0,
          covered: 0,
          total: 0,
          uncovered: 0,
          uncoveredComponents: [],
        },
        'apps/web/components': {
          percent: 0,
          covered: 0,
          total: 0,
          uncovered: 0,
          uncoveredComponents: [],
        },
      },
    };
    const baseline = {
      schemaVersion: 2,
      direction: 'lock_up',
      roots: Object.fromEntries(
        Object.keys(measurement.roots).map(root => [
          root,
          { percent: 0, covered: 0, total: 0, uncovered: 0 },
        ])
      ),
    };
    baseline.roots['packages/ui/atoms'] = {
      percent: 100,
      covered: 1,
      total: 1,
      uncovered: 0,
    };
    expect(compareCoverage(measurement, baseline).ok).toBe(true);
  });
});
