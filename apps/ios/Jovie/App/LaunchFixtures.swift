import Foundation

/// The only place sample content may enter the app. Every function returns
/// nothing for a launch that uses live sign-in, so a real artist never sees
/// made-up items or numbers (JOV-17976). `scripts/ios-best-practices-lint.sh`
/// fails when sample data is used anywhere else.
enum LaunchFixtures {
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

extension LaunchFixtures {
  struct Bar {
    let state: JovieBarState
    let width: CGFloat?
    let largest: Bool
  }

  static func bar(for mode: LaunchMode = .current()) -> Bar? {
    guard mode == .uiTestingChat else { return nil }
    let arguments = ProcessInfo.processInfo.arguments
    func value(_ key: String) -> String? {
      guard let index = arguments.firstIndex(of: key) else { return nil }
      return arguments.dropFirst(index + 1).first
    }
    let state: JovieBarState
    switch value("-bar-state") {
    case "ask": state = .ask
    case "small": state = .small
    case "approval": state = .approval("Playlist pitch", "14 playlists, today", true, true)
    case "undo": state = .undo("Pitch approved", true, .now.addingTimeInterval(4))
    case "listening": state = .listening(0.7)
    case "question": state = .question("checklist", "Becomes a task", "Friday, Jan 1", "Cancel", "Send")
    default: return nil
    }
    let size = value("-bar-size")
    return Bar(state: state, width: size == "375" ? 375 : size == "402" ? 402 : nil,
               largest: size == "largest")
  }
}
