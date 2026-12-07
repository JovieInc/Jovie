export const NATIVE_UI_FILE =
  /^apps\/(?:ios|mac|macos)\/.*\.(?:swift|xib|storyboard)$/;

// These files compose or feed the two Mac approval views.
const MAC_APPROVAL_FILES = [
  'apps/ios/JovieMac/JovieMacApp.swift',
  'apps/ios/JovieMac/MacApprovalEvidence.swift',
  'apps/ios/JovieMac/MacApprovalPreview.swift',
  'apps/ios/JovieMac/MacApprovalState.swift',
  'apps/ios/JovieMac/MacDevelopmentContent.swift',
];
const MAC_APPROVAL_VISUAL_TEST =
  'MacApprovalPreviewTests/testNativeViewsRenderAtWideSizesAcrossQueueStates';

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
  'ios-library-photos': {
    files: [
      'Library/PhotoDeckRenderer.swift',
      'Library/PhotoSwipeLedger.swift',
      'Library/PhotoSwipeView.swift',
    ],
    test: 'PRVisualUITests/testLibraryPhotos',
    attachment: 'pr-visual-library-photos',
  },
  'ios-shell': {
    files: ['AppShell/AppShellTabBar.swift', 'AppShell/AppShellView.swift'],
    test: 'PRVisualUITests/testShell',
    attachment: 'pr-visual-shell',
  },
};

export function nativeVisualSurfacesForFile(file) {
  const prefix = 'apps/ios/Jovie/Features/';
  return Object.keys(nativeVisualSurfaces).filter(screen => {
    const surface = nativeVisualSurfaces[screen];
    if (file === '.github/scripts/pr-visual-native-capture.mjs')
      return screen === 'ios-shell' || surface.platform === 'macos';
    return surface.files.includes(
      surface.platform === 'macos'
        ? file
        : file.startsWith(prefix) && file.slice(prefix.length)
    );
  });
}
