export const NATIVE_UI_FILE =
  /^apps\/(?:ios|mac|macos)\/.*\.(?:swift|xib|storyboard)$/;

// Each entry names the XCTest and attachment that prove this screen rendered.
export const nativeVisualSurfaces = {
  'ios-library': {
    files: ['Library/LibraryModels.swift', 'Library/LibrarySurfaceView.swift'],
    test: 'JovieUITests/testLibraryLaunchShowsPopulatedAssets',
    attachment: 'library-populated',
  },
  'ios-library-item': {
    files: ['Library/LibrarySurfaceView.swift'],
    test: 'JovieUITests/testLibraryAssetTapOpensDedicatedItemScreen',
    attachment: 'library-item-screen',
  },
  'ios-entity-rail': {
    files: ['AppShell/EntityContextSheet.swift'],
    test: 'PRVisualUITests/testEntityRail',
    attachment: 'pr-visual-entity-rail',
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
  // Changes to the producer exercise the shell fixture through the regular gate.
  if (file === '.github/scripts/pr-visual-native-capture.mjs')
    return ['ios-shell'];
  const prefix = 'apps/ios/Jovie/Features/';
  if (!file.startsWith(prefix)) return [];
  const relative = file.slice(prefix.length);
  return Object.keys(nativeVisualSurfaces).filter(screen =>
    nativeVisualSurfaces[screen].files.includes(relative)
  );
}
