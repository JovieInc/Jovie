import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Empty-state heading casing guard (docs/design-system/pen-briefs/empty-states.md).
 *
 * Every page that has no data uses one anatomy: a sentence-case heading, one
 * line of help, one action (Tim's casing rule: sentence case for app headings,
 * Title Case for buttons and labels; `.claude/rules/ui.md`, JOV-17986). The
 * label-casing lint does not read the `heading` prop, so mixed "No work yet" /
 * "No Contacts Yet" headings shipped side by side. This scans every literal
 * `heading` on EmptyState and TableEmptyState.
 *
 * Exempt by design: `presentation='quiet'` (one calm sentence) and
 * `variant='error'` (recovery copy owned by the RecoveryState contract), and
 * any element with a `ui-casing-allow:` comment, as for the casing lint.
 *
 * KNOWN holds existing Title Case headings that predate the sentence-case
 * rule. It may only shrink: fix one and delete its line. A new Title Case
 * heading fails here.
 */

const requireCjs = createRequire(import.meta.url);
const { isSentenceCase, toCanonicalSentenceCase } = requireCjs(
  '../../../eslint-rules/canonical-ui-label-casing-utils.js'
) as {
  isSentenceCase: (value: string) => boolean;
  toCanonicalSentenceCase: (value: string) => string;
};

const WEB_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..'
);
const SCAN_ROOTS = ['app', 'components'];
const EMPTY_STATE_TAGS = new Set(['EmptyState', 'TableEmptyState']);
const SKIP_FILE = /\.(test|spec|stories)\.tsx$/;

const KNOWN = new Set([
  "components/features/dashboard/audience/AudienceOverview.tsx#Get Your First Fan's Name",
  'app/app/(shell)/dashboard/releases/[releaseId]/downloads/PromoDownloadsTable.tsx#No Downloads Yet',
  'app/app/(shell)/library/LibrarySurface.tsx#No Work Yet',
  'app/app/(shell)/library/LibrarySurface.tsx#No Work Matches',
  'app/app/(shell)/links/LinksPageClient.tsx#No Links Yet',
  'app/app/(shell)/profiles/ProfilesWorkspace.tsx#No Identity Selected',
  'app/app/(shell)/profiles/ProfilesWorkspace.tsx#No Profiles Yet',
  'components/features/admin/ActivityTableUnified.tsx#No Recent Activity',
  'components/features/admin/agent-os/AgentOsRunsPanel.tsx#No AgentOS runs',
  'components/features/admin/hud/FounderFunnelDrilldown.tsx#No Records In This Stage',
  'components/features/dashboard/organisms/EarningsTab.tsx#No Tips Yet',
  'components/features/dashboard/organisms/contacts-table/ContactsTable.tsx#No Contacts Yet',
  'components/features/dashboard/organisms/dsp-presence/DspPresenceView.tsx#No DSP Profiles Found',
  'components/features/dashboard/organisms/jovie-work-feed/JovieWorkFeed.tsx#Nothing Shipped In This Window',
  'components/features/dashboard/organisms/release-provider-matrix/ReleaseTable.tsx#No Releases Found',
  'components/features/dashboard/organisms/release-provider-matrix/ReleaseTableWithTracks.tsx#No Releases Found',
  'components/features/dashboard/organisms/release-provider-matrix/ReleasesEmptyState.tsx#Finding Your Music',
  'components/features/dashboard/organisms/release-provider-matrix/ReleasesEmptyState.tsx#Some Music Found',
  'components/features/dashboard/organisms/tour-dates/TourDatesEmptyState.tsx#Set Up Bandsintown Integration',
  'components/features/dashboard/organisms/tour-dates/TourDatesEmptyState.tsx#Connect Your Tour Dates',
  'components/features/dashboard/organisms/tour-dates/TourDatesTable.tsx#No Tour Dates',
  'components/features/dashboard/release-tasks/ReleaseTaskEmptyState.tsx#Your Release Playbook',
  'components/features/dashboard/tasks/TasksPageClient.tsx#No Task Selected',
  'components/features/dashboard/tasks/TasksPageClient.tsx#Nothing Needs You Right Now',
  "components/features/dashboard/tasks/TasksPageClient.tsx#Couldn't Load Tasks",
  'components/features/dashboard/youtube/YouTubeChannelPilotPanel.tsx#Founder Authorization Required',
  'components/features/dashboard/youtube/YouTubeChannelPilotPanel.tsx#Authorized Channel Is Waiting for Its First Sync',
  'components/features/onboarding/OnboardingProfileRail.tsx#Your Work Goes Here',
  'components/features/opportunity-inbox/OpportunityInboxEmptyState.tsx#Your Inbox Is Clear',
]);

function listTsx(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listTsx(path);
    return entry.name.endsWith('.tsx') && !SKIP_FILE.test(entry.name)
      ? [path]
      : [];
  });
}

function literal(
  init: ts.JsxAttributeValue | undefined
): string | null | undefined {
  if (!init) return undefined;
  if (ts.isStringLiteral(init)) return init.text;
  if (ts.isJsxExpression(init) && init.expression) {
    const e = init.expression;
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))
      return e.text;
  }
  return null;
}

export function findEmptyStateHeadings(path: string, source: string) {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const found: Array<{ heading: string; exempt: boolean }> = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
      EMPTY_STATE_TAGS.has(node.tagName.getText(file))
    ) {
      const attrs = new Map<string, string | null | undefined>();
      for (const prop of node.attributes.properties) {
        if (ts.isJsxAttribute(prop))
          attrs.set(prop.name.getText(file), literal(prop.initializer));
      }
      const heading = attrs.get('heading');
      if (typeof heading === 'string') {
        const before = source.slice(
          Math.max(0, node.getStart(file) - 240),
          node.getStart(file)
        );
        found.push({
          heading,
          exempt:
            attrs.get('presentation') === 'quiet' ||
            attrs.get('variant') === 'error' ||
            /ui-casing-allow:[^\n]*\n?[^\n]*$/.test(before),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe('empty-state heading casing', () => {
  it('flags Title Case headings and honours the exemptions', () => {
    const found = findEmptyStateHeadings(
      'x.tsx',
      [
        "<EmptyState heading='No work yet' />;",
        "<TableEmptyState heading='No Links Yet' />;",
        "<EmptyState presentation='quiet' heading='Nothing needs you.' />;",
        "<EmptyState variant='error' heading='Chat could not load.' />;",
        '<EmptyState heading={title} />;',
      ].join('\n')
    );
    expect(found).toEqual([
      { heading: 'No work yet', exempt: false },
      { heading: 'No Links Yet', exempt: false },
      { heading: 'Nothing needs you.', exempt: true },
      { heading: 'Chat could not load.', exempt: true },
    ]);
    expect(isSentenceCase('No work yet')).toBe(true);
    expect(isSentenceCase('No Links Yet')).toBe(false);
  });

  it('keeps every literal EmptyState heading in sentence case', () => {
    const offenders: string[] = [];
    for (const root of SCAN_ROOTS) {
      for (const path of listTsx(join(WEB_ROOT, root))) {
        const rel = relative(WEB_ROOT, path);
        const source = readFileSync(path, 'utf8');
        if (!/<(Table)?EmptyState\b/.test(source)) continue;
        for (const { heading, exempt } of findEmptyStateHeadings(rel, source)) {
          if (
            exempt ||
            isSentenceCase(heading) ||
            KNOWN.has(`${rel}#${heading}`)
          )
            continue;
          offenders.push(
            `${rel}: "${heading}" -> "${toCanonicalSentenceCase(heading)}"`
          );
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
