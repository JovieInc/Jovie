// Offline, didn't load, turned off and paying. Each test shows several states.
export const STATE_FILES = [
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
export const STATE_SCREENS = [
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
