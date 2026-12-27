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

  enum Overlay: String, CaseIterable {
    case microphone = "-microphone-off"
    case locked = "-locked"
    case hosting = "-film-together"
    case failed = "-film-failed"
  }

  static var showsFilmSheet: Bool { overlay == .hosting || overlay == .failed }

  static var overlay: Overlay? {
    guard LaunchMode.current() == .uiTestingChat else { return nil }
    return Overlay.allCases.first { ProcessInfo.processInfo.arguments.contains($0.rawValue) }
  }

  /// Shows Work the way a normal launch does, with no catalog source.
  static let noCatalogArgument = "-ui-testing-library-no-catalog"

  static func audience(for launchMode: LaunchMode) -> AudienceHighlightsLoadState {
    if launchMode == .uiTestingAudience && ProcessInfo.processInfo.arguments.contains("-loading-audience") {
      return .loading
    }
    if launchMode == .uiTestingAudience && ProcessInfo.processInfo.arguments.contains("-empty-audience") {
      return .loaded(.init(
        rangeLabel: "Last 7 days", heroLabel: "Profile views", heroValue: 0, heroDeltaLabel: nil,
        statTiles: [.init(label: "Unique fans", value: 0, hint: nil)], chatPrompt: "Grow my audience"
      ))
    }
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
    guard usesActionLoops(for: launchMode) else { return nil }
    if launchMode == .uiTestingCalendar {
      let arguments = ProcessInfo.processInfo.arguments
      if arguments.contains("-failed-calendar") { return nil }
      if arguments.contains("-empty-calendar") {
        return .init(
          rangeLabel: "Calendar", pendingReviewCount: 0, upcomingEvents: [], pendingEvents: [],
          upcomingReleases: [], chatPrompt: "Plan my next release"
        )
      }
    }
    return .preview
  }

  static func inbox(for launchMode: LaunchMode) -> MobileActionLoopInboxResponse? {
    guard usesActionLoops(for: launchMode) else { return nil }
    if launchMode == .uiTestingInbox && ProcessInfo.processInfo.arguments.contains("-empty-inbox") {
      return .init(pendingCount: 0, items: [], emptyActionCards: [], chatPrompt: "Review my inbox")
    }
    return .preview
  }

  /// Nil means there is no catalog to read, which is not the same as an empty
  /// one. A normal launch has none until the mobile library API ships (JOV-8459).
  static func library(
    for launchMode: LaunchMode,
    arguments: [String] = ProcessInfo.processInfo.arguments
  ) -> [LibraryAsset]? {
    guard !launchMode.usesLiveAuth, !arguments.contains(noCatalogArgument) else { return nil }
    if launchMode == .uiTestingLibrary {
      if arguments.contains("-empty-work") { return [] }
      if arguments.contains("-search-miss") { return Array(LibraryFeed.previewAssets.prefix(1)) }
    }
    if launchMode == .uiTestingStorefrontReleases {
      return LibraryFeed.storefrontReleaseAssets
    }
    return launchMode.usesEmptyLibraryPreview ? [] : LibraryFeed.previewAssets
  }
}

extension MobileAudienceHighlightsResponse {
  static let preview = MobileAudienceHighlightsResponse(
    rangeLabel: "Last 7 days",
    heroLabel: "Profile views",
    heroValue: 1284,
    heroDeltaLabel: "+18% vs last week",
    statTiles: [
      MobileAudienceHighlightsStatTile(label: "Unique fans", value: 963, hint: nil),
      MobileAudienceHighlightsStatTile(label: "Subscribed fans", value: 531, hint: "55% of fans"),
      MobileAudienceHighlightsStatTile(label: "Link clicks", value: 893, hint: nil),
      MobileAudienceHighlightsStatTile(label: "Listen clicks", value: 342, hint: nil),
    ],
    chatPrompt: "Ask Jovie about my audience trends and who is engaging most.",
    profileViewsByDay: [79, 100, 95, 157, 169, 259, 425]
  )
}
