// Release, alert and share surfaces whose pages read a database the capture runs
// without. Each file maps to the story that paints the same component.
const RELEASE_STORIES = [
  [
    'organisms-releasesidebar-releaseresultspanel--full',
    ['components/organisms/release-sidebar/ReleaseResultsPanel.tsx'],
  ],
  [
    'organisms-releasesidebar-releaseresultspanel--partial',
    ['components/organisms/release-sidebar/ReleaseResultsPanel.stories.tsx'],
  ],
  [
    'organisms-releasesidebar-releaseresultspanel--empty',
    ['app/api/dashboard/releases/[releaseId]/analytics/route.ts'],
  ],
  // The unlisted artist link: its page and metadata end in this alerts signup.
  [
    'features-alerts-unpublishedentityalerts--with-entity-title',
    [
      'app/a/[handle]/[slug]/page.tsx',
      'components/features/alerts/UnpublishedEntityAlerts.stories.tsx',
      'components/features/alerts/UnpublishedEntityAlerts.tsx',
    ],
  ],
  [
    'features-askjovie-askjoviewidget--open',
    [
      'components/features/ask-jovie/AskJovieWidget.stories.tsx',
      'components/features/ask-jovie/AskJovieWidget.tsx',
    ],
  ],
  [
    'features-release-releasecountdown--default',
    [
      'components/features/release/ReleaseCountdown.stories.tsx',
      'components/features/release/ReleaseCountdown.tsx',
    ],
  ],
  [
    'features-release-unreleasedreleasehero--default',
    [
      'components/features/release/UnreleasedReleaseHero.stories.tsx',
      'components/features/release/UnreleasedReleaseHero.tsx',
    ],
  ],
  // The full plan paints every moment label from the shared plan data.
  [
    'features-releases-releasecalendar--full-plan',
    [
      'lib/release-planning/demo-plan.ts',
      'lib/release-planning/moment-display.ts',
    ],
  ],
  // The release task panel paints the shared overdue rule on an old release.
  [
    'dashboard-releasetasks-releasetaskchecklist--old-release',
    [
      'components/features/dashboard/release-tasks/ReleaseTaskChecklist.stories.tsx',
      'components/features/dashboard/release-tasks/ReleaseTaskChecklist.tsx',
      'lib/tasks/task-due-date.ts',
    ],
  ],
  // An upcoming release paints the shared date label in its narrowest column.
  ['dashboard-releases-shellreleaserow--upcoming', ['lib/format-drop-date.ts']],
  // An unknown share token: the page falls through to this boundary.
  [
    'public-routes-librarysharedropnotfound--default',
    [
      'app/drop/[token]/not-found.stories.tsx',
      'app/drop/[token]/not-found.tsx',
      'app/drop/[token]/page.tsx',
    ],
  ],
  // The founder demo reads its steps and script from this module.
  [
    'features-demo-founderdemorecordingsurface--default',
    ['lib/demo-founder-video.ts'],
  ],
  // The creator dialog is the only screen that calls this route.
  [
    'library-librarysharedropcreator--link-ready',
    ['app/api/library/share-drops/route.ts'],
  ],
  [
    'features-home-homenotificationcard--default',
    ['components/features/home/home-page-content.ts'],
  ],
  [
    'features-home-homeprofileshowcase--mock-home',
    ['components/features/home/home-surface-seed.ts'],
  ],
];

export function registerReleaseStoryRoutes(storyRoutes) {
  for (const [id, files] of RELEASE_STORIES) {
    for (const file of files) {
      storyRoutes.set(
        `apps/web/${file}`,
        `/iframe.html?id=${id}&viewMode=story`
      );
    }
  }
}
