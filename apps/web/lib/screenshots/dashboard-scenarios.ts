import type { ScreenshotScenarioSeed } from './registry';

/** App-shell captures that marketing pages may show. */
export const DASHBOARD_MARKETING_SCENARIOS: readonly ScreenshotScenarioSeed[] =
  [
    {
      id: 'design-studio-music-ai-command-desktop',
      title: 'Design Studio — Music AI Command Surface',
      route: '/demo/showcase/music-ai-command',
      waitFor: '[data-testid="demo-showcase-music-ai-command"]',
      publicExportPath: 'design-studio-music-ai-command.png',
    },
    {
      id: 'design-studio-shell-lyrics-desktop',
      title: 'Design Studio — Lyrics View',
      route: '/demo/showcase/shell-lyrics',
      waitFor: '[data-testid="demo-showcase-shell-lyrics"]',
      publicExportPath: 'design-studio-shell-lyrics.png',
    },
    {
      id: 'design-studio-shell-library-desktop',
      title: 'Design Studio — Library View',
      route: '/demo/showcase/shell-library',
      waitFor: '[data-testid="demo-showcase-shell-library"]',
      publicExportPath: 'design-studio-shell-library.png',
    },
    {
      id: 'design-studio-shell-track-desktop',
      title: 'Design Studio — Track View',
      route: '/demo/showcase/shell-track',
      waitFor: '[data-testid="demo-showcase-shell-track"]',
      publicExportPath: 'design-studio-shell-track.png',
    },
    {
      id: 'dashboard-releases-desktop',
      title: 'Releases Dashboard',
      route: '/demo',
      waitFor: '[data-testid="releases-matrix"]',
      publicExportPath: 'releases-dashboard-full.png',
      playerTimestamp: '1:18',
      fixedNow: '2026-06-12T16:00:00.000Z',
    },
    {
      id: 'dashboard-releases-sidebar-desktop',
      title: 'Releases With Sidebar',
      route: '/demo',
      waitFor: '[data-testid="release-sidebar"]',
      interaction: 'open-first-release',
      publicExportPath: 'releases-dashboard-sidebar.png',
      playerTimestamp: '1:42',
      fixedNow: '2026-06-12T16:00:00.000Z',
    },
    {
      id: 'dashboard-release-sidebar-detail-desktop',
      title: 'Release Sidebar Detail',
      route: '/demo',
      waitFor: '[data-testid="release-sidebar"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="release-sidebar"]',
      interaction: 'open-first-release',
      publicExportPath: 'release-sidebar-detail.png',
      // After the demo artist's lead release, so it reads as out.
      fixedNow: '2026-12-20T16:00:00.000Z',
    },
    {
      id: 'dashboard-release-sidebar-platforms-desktop',
      title: 'Release Sidebar Platforms',
      route: '/demo',
      waitFor: '[data-testid="release-live-card"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="release-live-card"]',
      interaction: 'open-first-release',
      publicExportPath: 'release-sidebar-platforms.png',
      // After the demo artist's lead release, so it reads as out.
      fixedNow: '2026-12-20T16:00:00.000Z',
    },
    {
      id: 'audience-overview-desktop',
      title: 'Audience Overview',
      route: '/demo/showcase/audience',
      waitFor: '[data-testid="audience-overview-growth"]',
      publicExportPath: 'audience-overview.png',
      cropAboveSelector: 'section[data-testid="audience-overview"] + div',
    },
    {
      id: 'audience-overview-mobile',
      title: 'Audience Overview Mobile',
      route: '/demo/showcase/audience',
      waitFor: '[data-testid="audience-overview-growth"]',
      viewport: 'mobile',
      publicExportPath: 'audience-overview-phone.png',
      cropAboveSelector: 'section[data-testid="audience-overview"] + div',
    },
    {
      id: 'release-catalog-desktop',
      title: 'Release Catalog',
      route: '/demo/showcase/released-catalog',
      waitFor: '[data-testid="releases-matrix"]',
      publicExportPath: 'release-catalog.png',
      fixedNow: '2026-12-23T18:00:00.000Z',
    },
    {
      id: 'release-catalog-mobile',
      title: 'Release Catalog Mobile',
      route: '/demo/showcase/released-catalog',
      waitFor: '[data-testid="releases-matrix"]',
      viewport: 'mobile',
      publicExportPath: 'release-catalog-phone.png',
      fixedNow: '2026-12-23T18:00:00.000Z',
    },
  ];

/** Page pixels kept around locator captures whose element has no inset itself. */
export const CAPTURE_PADDING: Readonly<Record<string, number>> = {
  'dashboard-release-sidebar-platforms-desktop': 12,
};
