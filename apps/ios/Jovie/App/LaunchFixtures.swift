import Foundation

/// The only place sample content may enter the app. Every function returns
/// nothing for a launch that uses live sign-in, so a real artist never sees
/// made-up items or numbers (JOV-17976). `scripts/ios-best-practices-lint.sh`
/// fails when sample data is used anywhere else.
enum LaunchFixtures {
  /// Shows Work the way a normal launch does, with no catalog source.
  static let noCatalogArgument = "-ui-testing-library-no-catalog"

  static func audience(for launchMode: LaunchMode) -> AudienceHighlightsLoadState {
    if launchMode == .uiTestingAudience && ProcessInfo.processInfo.arguments.contains("-loading-audience") {
      return .loading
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
