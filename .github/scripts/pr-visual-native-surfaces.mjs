export const NATIVE_UI_FILE =
  /^apps\/(?:ios|mac|macos)\/.*\.(?:swift|xib|storyboard)$/;

// These files compose or feed the two Mac approval views.
const MAC_APPROVAL_FILES = [
  'apps/ios/Jovie/App/AppState+FirstValueLanding.swift',
  'apps/ios/Jovie/App/AppState.swift',
  'apps/ios/Jovie/App/Configuration.swift',
  'apps/ios/Jovie/App/LaunchMode.swift',
  'apps/ios/Jovie/App/MobileAuthReturn.swift',
  'apps/ios/Jovie/App/MobileBrowserAuthURLBuilder.swift',
  'apps/ios/Jovie/Core/AuthTokenExchange.swift',
  'apps/ios/Jovie/Core/MobileAuthFinalization.swift',
  'apps/ios/Jovie/Core/NativeSessionRevoker.swift',
  'apps/ios/Jovie/Core/ScreenBrightnessManager.swift',
  'apps/ios/Jovie/Features/Auth/MobileAuthCoordinator.swift',
  'apps/ios/JovieMac/JovieMacApp.swift',
  'apps/ios/JovieMac/MacApprovalEvidence.swift',
  'apps/ios/JovieMac/MacApprovalPreview.swift',
  'apps/ios/JovieMac/MacApprovalState.swift',
  'apps/ios/JovieMac/MacApprovalsClient.swift',
  'apps/ios/JovieMac/MacLiveApprovalRoot.swift',
  'apps/ios/JovieMac/MacDevelopmentContent.swift',
  'apps/web/app/api/mobile/v1/approvals/[id]/evidence/route.ts',
];
const MAC_APPROVAL_VISUAL_TEST =
  'MacApprovalPreviewTests/testNativeViewsRenderAtWideSizesAcrossQueueStates';

// Shared tokens and controls repaint every root screen, so a theme change has
// to show all of them. Kept at the 8 screens the PR comment can display.
const SHARED_THEME_FILE = 'DesignSystem/JovieTheme.swift';

// Each entry names the XCTest and attachment that prove this screen rendered.
export const nativeVisualSurfaces = {
  'mac-approval-home': {
    platform: 'macos',
    files: MAC_APPROVAL_FILES,
    test: MAC_APPROVAL_VISUAL_TEST,
    attachment: 'Home ultrawide',
  },
  'mac-approval-inbox': {
    platform: 'macos',
    files: MAC_APPROVAL_FILES,
    test: MAC_APPROVAL_VISUAL_TEST,
    attachment: 'Inbox seven sample approvals',
  },
  'ios-auth': {
    files: [
      'App/JovieApp.swift',
      'App/LiveRootContainer.swift',
      'Auth/AuthScreen.swift',
      'App/MobileAuthReturn.swift',
      'App/MobileBrowserAuthURLBuilder.swift',
      'Core/AuthTokenExchange.swift',
      'Core/NativeSessionRevoker.swift',
      'Features/Auth/MobileAuthCoordinator.swift',
    ],
    test: 'JovieUITests/testSignedOutLaunchShowsAuthScreen',
    attachment: 'signed-out',
  },
  'ios-calendar': {
    files: ['Calendar/CalendarSurfaceView.swift', SHARED_THEME_FILE],
    test: 'JovieUITests/testCalendarLaunchShowsSurface',
    attachment: 'calendar-preview',
  },
  'ios-library': {
    files: [
      'Library/LibraryModels.swift',
      'Library/LibrarySurfaceView.swift',
      SHARED_THEME_FILE,
    ],
    test: 'JovieUITests/testLibraryLaunchShowsPopulatedAssets',
    attachment: 'library-populated',
  },
  'ios-library-item': {
    files: ['Library/LibrarySurfaceView.swift'],
    test: 'JovieUITests/testLibraryAssetTapOpensDedicatedItemScreen',
    attachment: 'library-item-screen',
  },
  // Work as a signed-in artist sees it: no sample items.
  'ios-library-no-catalog': {
    files: [
      'App/LaunchFixtures.swift',
      'App/RootView.swift',
      'Library/LibraryModels.swift',
      'Library/LibrarySurfaceView.swift',
    ],
    test: 'PRVisualUITests/testLibraryWithoutCatalog',
    attachment: 'pr-visual-library-no-catalog',
  },
  'ios-entity-rail': {
    files: ['AppShell/EntityContextSheet.swift'],
    test: 'PRVisualUITests/testEntityRail',
    attachment: 'pr-visual-entity-rail',
  },
  'ios-library-recording-day': {
    files: [
      'App/AppRouteManifest.swift',
      'Library/LibraryCollectionControls.swift',
    ],
    test: 'PRVisualUITests/testLibraryRecordingDay',
    attachment: 'pr-visual-library-recording-day',
  },
  'ios-library-photos': {
    files: [
      'Photos/PhotoDeckRenderer.swift',
      'Photos/PhotoDeckSummary.swift',
      'Photos/PhotoSwipeLedger.swift',
      'Photos/PhotoSwipeModel.swift',
      'Photos/PhotoSwipeView.swift',
    ],
    test: 'PRVisualUITests/testLibraryPhotos',
    attachment: 'pr-visual-library-photos',
  },
  'ios-vlog-collaboration': {
    files: ['AppShell/VlogCollaborationSheet.swift'],
    test: 'VlogCollaborationUITests/testVlogCollaborationOpensWithInviteAndJoinActions',
    attachment: 'pr-visual-vlog-collaboration',
  },
  'ios-shell': {
    files: [
      'AppShell/AppShellLeftDrawer.swift',
      'AppShell/AppShellTabBar.swift',
      'AppShell/AppShellView.swift',
      SHARED_THEME_FILE,
    ],
    test: 'PRVisualUITests/testShell',
    attachment: 'pr-visual-shell',
  },
  'ios-home': {
    files: [
      'Chat/ChatComposerBar.swift',
      'Chat/MobileChatView.swift',
      SHARED_THEME_FILE,
    ],
    test: 'PRVisualUITests/testHome',
    attachment: 'pr-visual-home',
  },
  'ios-chat': {
    files: [
      'Chat/MobileChatMerchOptionsView.swift',
      'Chat/MobileChatMessageViews.swift',
      'Chat/MobileChatToolCardView.swift',
      'Chat/MobileChatView.swift',
      SHARED_THEME_FILE,
    ],
    test: 'PRVisualUITests/testChat',
    attachment: 'pr-visual-chat',
  },
  'ios-dashboard': {
    files: ['Dashboard/DashboardView.swift', SHARED_THEME_FILE],
    test: 'PRVisualUITests/testDashboard',
    attachment: 'pr-visual-dashboard',
  },
  'ios-inbox': {
    files: ['Inbox/InboxSurfaceView.swift', SHARED_THEME_FILE],
    test: 'PRVisualUITests/testInbox',
    attachment: 'pr-visual-inbox',
  },
  'ios-audience': {
    files: ['Audience/AudienceHighlightsView.swift', SHARED_THEME_FILE],
    test: 'PRVisualUITests/testAudience',
    attachment: 'pr-visual-audience',
  },
  'ios-settings': {
    files: ['Settings/SettingsView.swift'],
    test: 'PRVisualUITests/testSettings',
    attachment: 'pr-visual-settings',
  },
};

export function nativeVisualSurfacesForFile(file) {
  const iosPrefix = 'apps/ios/Jovie/';
  const featurePrefix = 'Features/';
  const iosPath = file.startsWith(iosPrefix)
    ? file.slice(iosPrefix.length)
    : null;
  const legacyFeaturePath = iosPath?.startsWith(featurePrefix)
    ? iosPath.slice(featurePrefix.length)
    : null;
  return Object.keys(nativeVisualSurfaces).filter(screen => {
    const surface = nativeVisualSurfaces[screen];
    if (file === '.github/scripts/pr-visual-native-capture.mjs')
      return screen === 'ios-shell' || surface.platform === 'macos';
    if (surface.platform === 'macos') return surface.files.includes(file);
    // A new or changed capture has to prove it still renders.
    if (file === '.github/scripts/pr-visual-native-surfaces.mjs')
      return surface.files.includes(SHARED_THEME_FILE);
    return (
      surface.files.includes(iosPath) ||
      surface.files.includes(legacyFeaturePath)
    );
  });
}
