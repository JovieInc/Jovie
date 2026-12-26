import Foundation

/// The only place sample content may enter the app. Every function returns
/// nothing for a launch that uses live sign-in, so a real artist never sees
/// made-up items or numbers (JOV-17976). `scripts/ios-best-practices-lint.sh`
/// fails when sample data is used anywhere else.
enum LaunchFixtures {
  /// A scrollable local document keeps browser tests off the network.
  static var publicProfileHTML: String? {
    guard ProcessInfo.processInfo.arguments.contains("-ui-testing-ready") else { return nil }
    return """
      <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
      <style>
        body {background:#101115;color:white;font:17px -apple-system;margin:0;min-height:180vh}
        header {padding:calc(env(safe-area-inset-top) + 56px) 20px 32px;font-size:28px}
        nav {position:sticky;top:0;padding:calc(env(safe-area-inset-top) + 12px) 20px 12px 80px;background:#232429}
        main {padding:24px 20px}
      </style>
      <header>Vela Juniper</header><nav>Music</nav><main>Paper Comet</main>
      """
  }

  /// Shows Work the way a normal launch does, with no catalog source.
  static let noCatalogArgument = "-ui-testing-library-no-catalog"

  static func audience(for launchMode: LaunchMode) -> AudienceHighlightsLoadState {
    switch launchMode {
    case .uiTestingAudience,
         .uiTestingReady,
         .uiTestingAuthCallback,
         .uiTestingStorefrontIdentity,
         .uiTestingChat,
         .uiTestingChatEntityFixture,
         .uiTestingChatAllComponents,
         .uiTestingStorefrontChat,
         .uiTestingSettings,
         .uiTestingVenueMode,
         .uiTestingLibrary,
         .uiTestingStorefrontReleases,
         .uiTestingLibraryEmpty,
         .uiTestingInbox,
         .uiTestingInboxOffline,
         .uiTestingCalendar,
         .uiTestingCalendarOffline:
      return .loaded(.preview)
    default:
      return .idle
    }
  }

  static func usesActionLoops(for launchMode: LaunchMode) -> Bool {
    !launchMode.usesLiveAuth && !launchMode.holdsActionLoopLoading
  }

  static func calendar(for launchMode: LaunchMode) -> MobileActionLoopCalendarResponse? {
    usesActionLoops(for: launchMode) ? .preview : nil
  }

  static func inbox(for launchMode: LaunchMode) -> MobileActionLoopInboxResponse? {
    usesActionLoops(for: launchMode) ? .preview : nil
  }

  /// Nil means there is no catalog to read, which is not the same as an empty
  /// one. A normal launch has none until the mobile library API ships (JOV-8459).
  static func library(
    for launchMode: LaunchMode,
    arguments: [String] = ProcessInfo.processInfo.arguments
  ) -> [LibraryAsset]? {
    guard !launchMode.usesLiveAuth, !arguments.contains(noCatalogArgument) else { return nil }
    if launchMode == .uiTestingStorefrontReleases {
      return LibraryFeed.storefrontReleaseAssets
    }
    return launchMode.usesEmptyLibraryPreview ? [] : LibraryFeed.previewAssets
  }
}
