import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// JOV-17986. Existing inline hints, dropdowns, rails and pending migrations.
// Count occurrences so a second fork in an existing file still fails.
const existing: Readonly<Record<string, number>> = {
  'app/app/(shell)/admin/chat-playground/ChatUiPlayground.tsx': 1,
  'app/app/(shell)/admin/costs/CostToDeliver.tsx': 1,
  'app/app/(shell)/admin/investors/updates/InvestorUpdateReview.tsx': 1,
  'app/app/(shell)/admin/share-studio/page.tsx': 1,
  'app/app/(shell)/dashboard/profile/ProfilePageChat.tsx': 1,
  'app/app/(shell)/library/ArtistRulesSheet.tsx': 1,
  'app/app/(shell)/library/ReleaseDocumentsPanel.tsx': 2,
  'app/app/(shell)/library/YouTubeAssetDrawerPanels.tsx': 2,
  'components/features/admin/FounderReviewRegistry.tsx': 1,
  'components/features/admin/customer-recovery/CustomerRecoveryPanel.tsx': 1,
  'components/features/admin/hud/OvieLauncherRail.tsx': 1,
  'components/features/admin/hud/VisualQaReviewPanel.tsx': 1,
  'components/features/admin/ingest-profile-dropdown/IngestProfileDropdown.tsx': 1,
  'components/features/admin/leads/LeadGtmInsights.tsx': 1,
  'components/features/book/BookLandingPage.tsx': 1,
  'components/features/dashboard/dashboard-nav/DashboardNav.tsx': 1,
  'components/features/dashboard/molecules/artist-search-mode/UniversalLinkInputArtistSearchMode.tsx': 1,
  'components/features/dashboard/organisms/SettingsPaySection.tsx': 1,
  'components/features/dashboard/organisms/SettingsSmsAccessSection.tsx': 1,
  'components/features/dashboard/organisms/account-settings/ConnectedAccountsCard.tsx': 1,
  'components/features/dashboard/organisms/profile-contact-sidebar/ProfileAboutTab.tsx': 1,
  'components/features/dashboard/organisms/profile-contact-sidebar/ProfileLinkList.tsx': 3,
  'components/features/dashboard/organisms/profile-contact-sidebar/ProfileRailActivity.tsx': 1,
  'components/features/dashboard/organisms/tour-dates/TourDateSidebar.tsx': 2,
  'components/features/dashboard/release-tasks/CatalogTaskBuilderDialog.tsx': 1,
  'components/features/dashboard/release-tasks/MetadataAgentPanel.tsx': 1,
  'components/features/dashboard/youtube/ChannelIntelligencePanel.tsx': 1,
  'components/features/feedback/ErrorDialog.tsx': 1,
  'components/features/home/HeroSpotifyResults.tsx': 1,
  'components/features/profile/AboutSection.tsx': 1,
  'components/features/waitlist/WaitlistSpotifySearch.tsx': 1,
};

function scan(path: string, source: string) {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const results: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText(file);
      if (/^(?:p|div|section|h[1-6]|output|main)$/.test(tag)) {
        const content = node.children
          .map(c =>
            ts.isJsxText(c)
              ? c.text
              : ts.isJsxExpression(c) &&
                  c.expression &&
                  ts.isStringLiteralLike(c.expression)
                ? c.expression.text
                : ''
          )
          .join(' ')
          .trim()
          .replace(/\s+/g, ' ');
        if (
          /^(?:no [^.!?]{1,60} (?:yet|found|available|to show|match(?:es)?)\b|nothing (?:to show|here|found)|failed to load|(?:we )?(?:couldn.t|could not|unable to) load|something went wrong|[^.!?]{1,40} didn.t load)/i.test(
            content
          )
        )
          results.push(content);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return results;
}

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(path);
    else if (path.endsWith('.tsx') && !/\.(test|stories|spec)\.tsx$/.test(path))
      yield path;
  }
}

describe('shared screen states', () => {
  it('detects inline markup even beside a shared state and ignores unrelated copy', () => {
    const example = `<><EmptyState heading="No tracks yet"/><section><h2>No tracks yet</h2><p>{'Failed to load tracks'}</p></section><button>No thanks</button><PageErrorState message="Something went wrong"/></>`;
    expect(scan('Tracks.tsx', example)).toEqual([
      'No tracks yet',
      'Failed to load tracks',
    ]);
  });
  it('keeps empty and error copy in EmptyState, TableEmptyState or PageErrorState', () => {
    const violations: string[] = [];
    for (const dir of ['app/app/(shell)', 'components/features']) {
      for (const path of sources(dir)) {
        const text = readFileSync(path, 'utf8');
        if (
          !/(?:>|\{\s*['"`])\s*(?:no\s|nothing\s|failed to load|(?:we )?(?:couldn.t|could not|unable to) load|something went wrong|[^<>{}]{1,40} didn.t load)/i.test(
            text
          )
        )
          continue;
        const messages = scan(path, text);
        if (messages.length > (existing[path] ?? 0))
          violations.push(path + ' — ' + messages.join(', '));
      }
    }
    expect(violations).toEqual([]);
  });
});
