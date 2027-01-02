export const NATIVE_UI_FILE =
  /^apps\/(?:ios|mac|macos)\/.*\.(?:swift|xib|storyboard)$/;

// These files compose or feed the two Mac approval views.
const MAC_APPROVAL_FILES = [
  'apps/ios/Packages/JovieKit/Sources/JovieKit/ApprovalEnvelope.swift',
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

const AUDIENCE_FILES = [
  'Audience/AudienceHighlightsView.swift',
  'DesignSystem/JovieBar.swift',
  'DesignSystem/JovieTheme.swift',
  'App/LaunchFixtures.swift',
  'App/RootView.swift',
  'Core/MobileAudienceHighlightsResponse.swift',
  'AppShell/AppShellView.swift',
];
const AUDIENCE_TESTS = [
  'apps/ios/JovieTests/MobileAudienceHighlightsResponseTests.swift',
  'apps/ios/JovieUITests/JovieUITests.swift',
  'apps/ios/JovieUITests/PRVisualUITests.swift',
];

const PROFILE_FILES = [
  'Dashboard/PublicProfileBrowserView.swift',
  'App/LaunchFixtures.swift',
];
const PROFILE_TEST =
  'JovieUITests/testPublicProfileOpensInFullScreenEmbeddedBrowser';

// Offline, didn't load, turned off and paying. Each test shows several states.
const STATE_FILES = [
  'App/LaunchFixtures.swift',
  'DesignSystem/JovieBar.swift',
  'DesignSystem/JovieEmptyState.swift',
  'apps/ios/JovieTests/OfflineStateTests.swift',
  'apps/ios/JovieUITests/StateVisualUITests.swift',
];
const PLAN_FILES = [
  'AppShell/ApprovalShell.swift',
  'Chat/ChatApprovalBar.swift',
  'Core/MobilePlan.swift',
  'Settings/PlanView.swift',
  'apps/ios/JovieTests/MobilePlanTests.swift',
];
/** @type {[string, string[], string[]][]} */
const STATE_SCREENS = [
  [
    'testOffline',
    ['offline-inbox', 'offline-calendar', 'offline-audience', 'offline-chat'],
    [
      'App/RootView.swift',
      'Audience/AudienceHighlightsView.swift',
      'Calendar/CalendarSurfaceView.swift',
      'Chat/ChatApprovalBar.swift',
      'Core/Connectivity.swift',
      'Core/MobileHomeDataStore.swift',
      'Inbox/InboxSurfaceView.swift',
    ],
  ],
  [
    'testDidNotLoad',
    ['failed-inbox', 'failed-audience', 'failed-page'],
    [
      'Audience/AudienceHighlightsView.swift',
      'Dashboard/PublicProfileBrowserView.swift',
      'Inbox/InboxSurfaceView.swift',
    ],
  ],
  [
    'testLock',
    ['lock-failed', 'lock-no-passcode', 'app-cover'],
    ['Auth/BiometricLockView.swift'],
  ],
  [
    'testTalkStops',
    ['talk-nothing', 'talk-cut-off', 'talk-offline', 'speech-off'],
    ['AppShell/TalkOverlayView.swift'],
  ],
  [
    'testCameraStops',
    ['camera-off', 'take-not-saved'],
    [
      'Teleprompter/TeleprompterCameraPreview.swift',
      'Teleprompter/TeleprompterOverlayView.swift',
      'Teleprompter/TeleprompterStops.swift',
      'Teleprompter/TeleprompterViewModel.swift',
    ],
  ],
  [
    'testApprovalDidNotSend',
    ['approval-not-sent'],
    ['Chat/ApprovalStore.swift', 'Chat/ChatApprovalBar.swift'],
  ],
  [
    'testPayingInChat',
    [
      'plan-out',
      'plan-out-outside-us',
      'plan-wait',
      'plan-few',
      'plan-unchecked',
      'plan-card-failed',
      'finish-on-web',
    ],
    [
      ...PLAN_FILES,
      'Chat/MobileChatMessageViews.swift',
      'Chat/MobileChatView.swift',
    ],
  ],
  [
    'testPlan',
    ['plan-free', 'plan-pro'],
    [...PLAN_FILES, 'Settings/SettingsView.swift'],
  ],
  [
    'testLargestText',
    ['plan-out-large-text', 'talk-cut-off-large-text', 'plan-free-large-text'],
    PLAN_FILES,
  ],
];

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
  'ios-login': {
    files: [
      'App/UITestHarnessViews.swift',
      'apps/ios/Packages/JovieKit/Sources/JovieKit/GoogleMark.swift',
      'apps/ios/Packages/JovieKit/Sources/JovieKit/LoginModels.swift',
      'apps/ios/Packages/JovieKit/Sources/JovieKit/PhotoLoginScreen.swift',
      'apps/ios/Packages/JovieKit/Tests/JovieKitTests/PhotoLoginTests.swift',
    ],
    test: 'LoginUITests/testLoginRestingScreenOffersEveryMethod',
    attachment: 'login-rest',
  },
  'ios-audience-375': {
    files: AUDIENCE_FILES,
    testFiles: AUDIENCE_TESTS,
    test: 'PRVisualUITests/testAudienceNarrow',
    attachment: 'pr-visual-audience-375',
  },
  'ios-audience': {
    files: AUDIENCE_FILES,
    testFiles: AUDIENCE_TESTS,
    test: 'PRVisualUITests/testAudienceNumbers',
    attachment: 'pr-visual-audience',
  },
  'ios-audience-loading-375': {
    files: AUDIENCE_FILES,
    testFiles: AUDIENCE_TESTS,
    test: 'PRVisualUITests/testAudienceNarrow',
    attachment: 'pr-visual-audience-loading-375',
  },
  'ios-audience-loading': {
    files: AUDIENCE_FILES,
    testFiles: AUDIENCE_TESTS,
    test: 'PRVisualUITests/testAudienceLoading',
    attachment: 'pr-visual-audience-loading',
  },
  'ios-audience-large-text': {
    files: AUDIENCE_FILES,
    testFiles: AUDIENCE_TESTS,
    test: 'PRVisualUITests/testAudienceLargeText',
    attachment: 'pr-visual-audience-large-text',
  },
  'ios-audience-loading-large-text': {
    files: AUDIENCE_FILES,
    testFiles: AUDIENCE_TESTS,
    test: 'PRVisualUITests/testAudienceLargeText',
    attachment: 'pr-visual-audience-loading-large-text',
  },
  'ios-public-profile-375': {
    files: PROFILE_FILES,
    testFiles: ['apps/ios/JovieUITests/PRVisualUITests.swift'],
    test: 'PRVisualUITests/testProfileNarrow',
    attachment: 'pr-visual-profile-375',
  },
  'ios-public-profile': {
    files: PROFILE_FILES,
    testFiles: ['apps/ios/JovieUITests/JovieUITests.swift'],
    test: PROFILE_TEST,
    attachment: 'public-profile-browser',
  },
  'ios-public-profile-scrolled': {
    files: PROFILE_FILES,
    testFiles: ['apps/ios/JovieUITests/JovieUITests.swift'],
    test: PROFILE_TEST,
    attachment: 'public-profile-scrolled',
  },
  'ios-public-profile-large-text': {
    files: PROFILE_FILES,
    testFiles: ['apps/ios/JovieUITests/PRVisualUITests.swift'],
    test: 'PRVisualUITests/testProfileLargeText',
    attachment: 'pr-visual-profile-large-text',
  },
  'ios-empty-calendar': {
    files: [
      'Calendar/CalendarSurfaceView.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testCalendarEmpty',
    attachment: 'pr-visual-empty-calendar',
  },
  'ios-failed-calendar': {
    files: [
      'Calendar/CalendarSurfaceView.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testCalendarFailure',
    attachment: 'pr-visual-failed-calendar',
  },
  'ios-empty-inbox': {
    files: [
      'Inbox/InboxSurfaceView.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testInboxEmpty',
    attachment: 'pr-visual-empty-inbox',
  },
  'ios-empty-audience': {
    files: [
      'Audience/AudienceHighlightsView.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testAudienceEmpty',
    attachment: 'pr-visual-empty-audience',
  },
  'ios-microphone-off': {
    files: [
      'AppShell/TalkOverlayView.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testMicrophoneOff',
    attachment: 'pr-visual-microphone-off',
  },
  'ios-locked': {
    files: [
      'Auth/BiometricLockView.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testLocked',
    attachment: 'pr-visual-locked',
  },
  'ios-film-failed': {
    files: [
      'AppShell/VlogCollaborationSheet.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testFilmFailed',
    attachment: 'pr-visual-film-failed',
  },
  'ios-film-together': {
    files: [
      'AppShell/VlogCollaborationSheet.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testFilmTogether',
    attachment: 'pr-visual-film-together',
  },
  'ios-empty-work': {
    files: [
      'Library/LibrarySurfaceView.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testWorkEmpty',
    attachment: 'pr-visual-empty-work',
  },
  'ios-search-miss': {
    files: [
      'Library/LibrarySurfaceView.swift',
      'DesignSystem/JovieEmptyState.swift',
      'App/LaunchFixtures.swift',
    ],
    test: 'PRVisualUITests/testSearchMiss',
    attachment: 'pr-visual-search-miss',
  },
  'ios-calendar': {
    files: ['Calendar/CalendarSurfaceView.swift'],
    test: 'JovieUITests/testCalendarLaunchShowsSurface',
    attachment: 'calendar-preview',
  },
  'ios-library': {
    files: ['Library/LibraryModels.swift', 'Library/LibrarySurfaceView.swift'],
    test: 'JovieUITests/testLibraryLaunchShowsPopulatedAssets',
    attachment: 'library-populated',
  },
  'ios-library-item': {
    // The item screen renders filled and outlined JoviePillButtonStyle actions.
    files: [
      'DesignSystem/JovieTheme.swift',
      'Library/LibrarySurfaceView.swift',
    ],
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
  ...Object.fromEntries(
    ['ask', 'small', 'approval', 'undo', 'listening', 'question'].flatMap(
      state =>
        ['375', '402', 'largest']
          .filter(size => state !== 'approval' || size !== '402')
          .map(size => [
            `ios-shared-bar-${state}-${size}`,
            {
              files: ['DesignSystem/JovieBar.swift'],
              test: 'SharedBarUITests/testSharedBarStates',
              attachment: `shared-bar-${state}-${size}`,
            },
          ])
    )
  ),
  'ios-approval-flow': {
    files: [
      'App/RootView.swift',
      'App/LaunchFixtures.swift',
      'AppShell/ApprovalShell.swift',
      'Chat/ApprovalStore.swift',
      'Chat/PhoneApprovalClient.swift',
      'Chat/ChatApprovalBar.swift',
      'Chat/MobileChatView.swift',
      'apps/ios/JovieTests/ApprovalStoreTests.swift',
      'apps/ios/JovieUITests/SharedBarUITests.swift',
      'apps/ios/Packages/JovieKit/Sources/JovieKit/ApprovalEnvelope.swift',
    ],
    test: 'SharedBarUITests/testApproveUndoSwipeNextAndEmpty',
    attachment: 'shared-bar-empty',
  },
  'ios-shared-bar': {
    files: [
      'App/LaunchFixtures.swift',
      'Chat/ChatComposerBar.swift',
      'Chat/MobileChatMessageViews.swift',
      'Chat/MobileChatView.swift',
      'DesignSystem/JovieBar.swift',
      'DesignSystem/JovieTheme.swift',
      'apps/ios/JovieTests/AppShellChatFirstTests.swift',
      'apps/ios/JovieUITests/JovieUITests.swift',
      'apps/ios/JovieUITests/SharedBarUITests.swift',
    ],
    test: 'SharedBarUITests/testSharedBarStates',
    attachment: 'shared-bar-approval-402',
  },
  'ios-chat-workflow': {
    files: ['Chat/ComposerWorkflowSheet.swift', 'Chat/ChatComposerBar.swift'],
    test: 'VlogCollaborationUITests/testWorkflowLastRowPortrait',
    attachment: 'workflow-portrait',
  },
  'ios-teleprompter': {
    files: ['Teleprompter/TeleprompterOverlayView.swift'],
    test: 'VlogCollaborationUITests/testPromptControlsFitPhone',
    attachment: 'prompt-controls',
  },
  'ios-chat-video': {
    files: [
      'Chat/MobileChatView.swift',
      'Teleprompter/TeleprompterProposal.swift',
    ],
    test: 'JovieUITests/testAllChatComponentsRenderLabelsNotRawMarkup',
    attachment: 'chat-all-components-video',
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
    ],
    test: 'PRVisualUITests/testShell',
    attachment: 'pr-visual-shell',
  },
  ...Object.fromEntries(
    STATE_SCREENS.flatMap(([test, names, files]) =>
      names.map(name => [
        `ios-${name}`,
        {
          files: [...STATE_FILES, ...files],
          test: `StateVisualUITests/${test}`,
          attachment: `pr-visual-${name}`,
        },
      ])
    )
  ),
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
    if (surface.files.includes(file)) return true;
    if (surface.platform === 'macos' || file.startsWith('apps/ios/Packages/'))
      return surface.files.includes(file);
    return (
      surface.testFiles?.includes(file) ||
      surface.files.includes(iosPath) ||
      surface.files.includes(legacyFeaturePath)
    );
  });
}
