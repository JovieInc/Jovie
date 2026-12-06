export const NATIVE_UI_FILE =
  /^apps\/(?:ios|mac|macos)\/.*\.(?:swift|xib|storyboard)$/;

// Each entry names the XCTest and attachment that prove this screen rendered.
export const nativeVisualSurfaces = {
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

export function nativeVisualSurfaceForFile(file) {
  // Changes to the producer exercise the shell fixture through the regular gate.
  if (file === '.github/scripts/pr-visual-native-capture.mjs')
    return 'ios-shell';
  const prefix = 'apps/ios/Jovie/Features/';
  if (!file.startsWith(prefix)) return undefined;
  const relative = file.slice(prefix.length);
  return Object.keys(nativeVisualSurfaces).find(screen =>
    nativeVisualSurfaces[screen].files.includes(relative)
  );
}
