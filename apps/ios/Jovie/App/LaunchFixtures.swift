import Foundation

/// The only place sample content may enter the app. Every function returns
/// nothing for a launch that uses live sign-in, so a real artist never sees
/// made-up items or numbers (JOV-17976). `scripts/ios-best-practices-lint.sh`
/// fails when sample data is used anywhere else.
enum LaunchFixtures {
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
