import { routeChangedFiles } from './pr-visual-capture-surfaces.mjs';

// These files are exercised by capture-shell-pr-evidence.sh on a real iOS
// simulator. New native renderers stay fail-closed until they have a producer.
const IOS_SHELL_FILES = new Set([
  'apps/ios/Jovie/Features/AppShell/AppShellTabBar.swift',
  'apps/ios/Jovie/Features/AppShell/AppShellView.swift',
  'apps/ios/Jovie/Features/Chat/MobileChatMerchOptionsView.swift',
  'apps/ios/Jovie/Features/Inbox/InboxSurfaceView.swift',
  'apps/ios/Jovie/Features/Library/LibrarySurfaceView.swift',
]);

export function routeVisualReview(files) {
  return {
    web: routeChangedFiles(files.filter(file => !IOS_SHELL_FILES.has(file))),
    iosShell: files.filter(file => IOS_SHELL_FILES.has(file)),
  };
}
