import Foundation

/// The only place sample content may enter the app. Every function returns
/// nothing for a launch that uses live sign-in, so a real artist never sees
/// made-up items or numbers (JOV-17976). `scripts/ios-best-practices-lint.sh`
/// fails when sample data is used anywhere else.
enum LaunchFixtures {
  /// Exercise a narrow layout on the same simulator as the full-width capture.
  static var profileAudienceWidth: CGFloat? {
    let args = ProcessInfo.processInfo.arguments
    guard args.contains("-ui-testing-audience") || args.contains("-ui-testing-ready") else { return nil }
    return args.contains("-profile-audience-375") ? 375 : nil
  }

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

extension LaunchFixtures {
  struct Bar {
    let state: JovieBarState
    let width: CGFloat?
    let largest: Bool
  }

  /// The bar lives in signed-in Chat. These launches get a made-up account and
  /// an empty conversation, so Chat renders for real and never uses the network.
  static func signsInChat(for mode: LaunchMode) -> Bool {
    bar(for: mode) != nil || approvalQueue(for: mode) != nil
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

extension LaunchFixtures {
  /// The UI test exercises the real wire decoder, deadline and reply path.
  /// No URLSession exists in this launch.
  static func approvalQueue(for mode: LaunchMode) -> PhoneApprovalClient? {
    guard mode == .uiTestingChat,
          ProcessInfo.processInfo.arguments.contains("-ui-testing-approval-queue") else { return nil }
    let queue = Queue()
    return PhoneApprovalClient(base: URL(fileURLWithPath: "/fixture")) { request in
      try await queue.reply(request)
    }
  }

  private actor Queue {
    var titles = ["Playlist pitch", "Live video cover"]

    func reply(_ request: URLRequest) throws -> (Data, Int) {
      let answer = try request.httpBody.map { try JSONDecoder().decode([String:String].self, from: $0) }
      if answer != nil { titles.removeFirst() }
      let items = titles.map { title -> [String: Any] in
        let first = title == "Playlist pitch"
        return [
          "contract":"jovie.approval/v1", "workspace":"customer", "state":"open",
          "id": first ? "00000000-0000-4000-8000-000000000001" : "00000000-0000-4000-8000-000000000002",
          "revision":String(repeating: "a", count:32), "title":title, "risk":"low",
          "recommendation":first ? "14 playlists, today" : "One frame, tomorrow",
          "availableDecisions":["approve", "reject"], "source":"profile-approval"
        ]
      }
      let observation: [String: Any] = [
        "contract":"jovie.approval/v1", "workspace":"customer", "pendingCount":items.count, "items":items
      ]
      let response: [String: Any]
      if let decision = answer?["decision"] {
        response = ["decision":decision, "observation":observation]
      } else { response = observation }
      return (try JSONSerialization.data(withJSONObject: response), 200)
    }
  }
}
