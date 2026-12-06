export const IOS_SHELL_CAPTURE_FILES = new Set([
  'apps/ios/Jovie/Features/AppShell/AppShellTabBar.swift',
  'apps/ios/Jovie/Features/AppShell/AppShellView.swift',
  'apps/ios/Jovie/Features/Chat/MobileChatMerchOptionsView.swift',
  'apps/ios/Jovie/Features/Inbox/InboxSurfaceView.swift',
  'apps/ios/Jovie/Features/Library/LibraryModels.swift',
  'apps/ios/Jovie/Features/Library/LibrarySurfaceView.swift',
]);
export const NATIVE_UI_FILE =
  /^apps\/(?:ios|mac|macos)\/.*\.(?:swift|xib|storyboard)$/;
// Operator surfaces (admin, console, ops) have no deterministic capture. Match
// the word as a path segment, a file-name part ("admin-panel.tsx") or a
// CamelCase word ("AdminTable.tsx", "DevConsole.tsx"), never as letters inside
// another word: "ProfileDesktopSurface.tsx" contains "ops" and is not one.
export const OPERATOR_SURFACE_FILE =
  /(?:^|[/._-])(?:admin|console|ops)(?=$|[/._-])|(?:^|[/._-])(?:Admin|Console|Ops)(?=[A-Z]|$|[/._-])|[a-z0-9](?:Admin|Console|Ops)(?=[A-Z]|$|[/._-])/;
// Ordinary colocated tests are not a rendered surface. Stories and visual-QA
// specs remain candidates; this does not remove their actual component source.
// Web unit tests and native test targets (JovieTests, JovieUITests) never ship.
export const UNIT_TEST_FILE =
  /^(?:(?:apps\/web\/(?:app|components|features|lib)\/|packages\/ui\/).*\.(?:test|spec)\.[cm]?[jt]sx?|apps\/(?:ios|macos)\/[A-Za-z]+Tests\/[^.]+\.swift)$/;
