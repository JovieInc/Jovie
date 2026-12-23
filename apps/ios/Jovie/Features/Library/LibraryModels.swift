import Foundation

enum LibraryAssetType: String, CaseIterable, Identifiable, Sendable {
  case release
  case merch
  case smartLink
  case photo
  case press
  case video

  var id: String { rawValue }

  var title: String {
    switch self {
    case .release: return "Releases"
    case .merch: return "Merch"
    case .smartLink: return "Smart Links"
    case .photo: return "Photos"
    case .press: return "Press"
    case .video: return "Videos"
    }
  }

  var filterLabel: String {
    switch self {
    case .release: return "Releases"
    case .merch: return "Merch"
    case .smartLink: return "Links"
    case .photo: return "Photos"
    case .press: return "Docs"
    case .video: return "Videos"
    }
  }

  var singularTitle: String {
    switch self {
    case .release: return "Release"
    case .merch: return "Merch"
    case .smartLink: return "Smart Link"
    case .photo: return "Photo"
    case .press: return "Press"
    case .video: return "Video"
    }
  }

  var coverSymbol: String {
    switch self {
    case .release: return "opticaldisc"
    case .merch: return "tshirt"
    case .smartLink: return "link"
    case .photo: return "photo"
    case .press: return "doc.richtext"
    case .video: return "video.fill"
    }
  }
}

enum LibraryItemPresentation: Equatable, Sendable {
  case dedicatedScreen
  case sheet
}

/// Library list tap owns a dedicated left/main/right screen inside the
/// existing shell. Sheets are not the item destination (JOV-5210).
enum LibraryItemPresentationPolicy {
  static func presentation(for _: LibraryAsset) -> LibraryItemPresentation {
    .dedicatedScreen
  }

  static func shouldOpenSheet(for asset: LibraryAsset) -> Bool {
    presentation(for: asset) == .sheet
  }

  static func usesExistingRails() -> Bool {
    true
  }
}

enum LibraryItemScreenMetrics {
  static let coverSize: CGFloat = 72
  static let videoAspect: CGFloat = 16.0 / 9.0
  static let accessibilityIdentifier = "library-item-screen"
  static let backAccessibilityIdentifier = "library-item-back"
  static let titleAccessibilityIdentifier = "library-item-title"
  static let videoAccessibilityIdentifier = "library-item-video"
  /// `LibraryItemScreen` must be a passthrough accessibility container
  /// (`.accessibilityElement(children: .contain)`): without it the container
  /// identifier propagates to children and hides `library-item-back` from
  /// XCUITest (merge-queue failure ci:901f6f5b1c61b0c7fd39).
  static let requiresPassthroughAccessibilityContainer = true
}

enum LibraryLandingPolicy {
  static func defaultHome() -> LibraryHome { .catalog }

  static func homeAfterSavingVlog() -> LibraryHome { .collections }
}

enum LibraryHome: String, CaseIterable, Identifiable, Sendable {
  case catalog
  case collections
  case ideas
  case photos

  var id: String { rawValue }

  /// Catalog is offered only when there is a catalog to read. An empty tab
  /// would tell an artist with releases that they have none (JOV-17976).
  static func available(hasCatalog: Bool) -> [LibraryHome] {
    hasCatalog ? allCases : allCases.filter { $0 != .catalog }
  }

  func resolved(hasCatalog: Bool) -> LibraryHome {
    self == .catalog && !hasCatalog ? .collections : self
  }

  var title: String {
    switch self {
    case .catalog: return "Catalog"
    case .collections: return "Collections"
    case .ideas: return "Ideas"
    case .photos: return "Photos"
    }
  }

  var accessibilityIdentifier: String {
    "library-home-\(id)"
  }

  var emptyDetail: String {
    switch self {
    case .catalog: return "Switch filters or add assets from chat."
    case .collections: return "A script and the takes that match it land here together."
    case .ideas: return "Rough dumps land here untyped."
    case .photos: return "Your best recent photos, edited on this iPhone."
    }
  }
}

enum LibraryFilter: Equatable, Hashable, Identifiable, Sendable {
  case all
  case type(LibraryAssetType)

  var id: String {
    switch self {
    case .all: return "all"
    case let .type(type): return type.rawValue
    }
  }

  var title: String {
    switch self {
    case .all: return "All"
    case let .type(type): return type.filterLabel
    }
  }

  /// Catalog chips only. Smart links are a property on every asset, not a type.
  static let catalogChips: [LibraryFilter] = [
    .all,
    .type(.release),
    .type(.merch),
    .type(.press),
  ]

  /// Legacy alias used by older tests. Same as `catalogChips`.
  static let chips: [LibraryFilter] = catalogChips
}

struct LibraryAsset: Identifiable, Equatable, Sendable {
  let id: String
  let name: String
  let type: LibraryAssetType
  let isPublic: Bool
  let coverURL: URL?
  let liveStatLabel: String
  let publicURL: String?
  /// On-device file for locally recorded videos (teleprompter sessions).
  /// Nil for every remote storefront asset.
  let localVideoURL: URL?
  let recordedAt: Date?

  init(
    id: String,
    name: String,
    type: LibraryAssetType,
    isPublic: Bool,
    coverURL: URL?,
    liveStatLabel: String,
    publicURL: String?,
    localVideoURL: URL? = nil,
    recordedAt: Date? = nil
  ) {
    self.id = id
    self.name = name
    self.type = type
    self.isPublic = isPublic
    self.coverURL = coverURL
    self.liveStatLabel = liveStatLabel
    self.publicURL = publicURL
    self.localVideoURL = localVideoURL
    self.recordedAt = recordedAt
  }

  var typeBadge: String { type.singularTitle }
  var visibilityBadge: String { isPublic ? "Public" : "Private" }

  var jovieLinkLabel: String? {
    guard let publicURL, let url = URL(string: publicURL) else { return nil }
    let host = url.host ?? ""
    let path = url.path
    if host.isEmpty { return publicURL }
    return path.count > 1 ? "\(host)\(path)" : host
  }
}

struct LibraryCollection: Identifiable, Equatable, Sendable {
  let id: String
  let name: String
  let items: [LibraryAsset]

  var count: Int { items.count }

  var subtitle: String {
    let takeWord = count == 1 ? "take" : "takes"
    return "Collection · \(count) \(takeWord)"
  }
}

/// Maps completed teleprompter sessions into Library video assets
/// (JOV-5075). Only sessions whose recording finished *and* whose video file
/// still exists on disk surface here — recording/failed sessions never leak
/// into Library.
enum LibraryVlogVideos {
  static func assets(
    from sessions: [VlogSessionRecord],
    store: VlogSessionStore,
    fileManager: FileManager = .default,
    now: Date = Date()
  ) -> [LibraryAsset] {
    sessions.compactMap { session in
      guard session.status == .completed else { return nil }
      let videoURL = store.videoURL(for: session)
      guard fileManager.fileExists(atPath: videoURL.path) else { return nil }

      return LibraryAsset(
        id: "vlog-\(session.id.uuidString)",
        name: session.scriptTitle,
        type: .video,
        isPublic: false,
        coverURL: nil,
        liveStatLabel: statLabel(for: session, now: now),
        publicURL: nil,
        localVideoURL: videoURL,
        recordedAt: session.createdAt
      )
    }
  }

  private static func statLabel(for session: VlogSessionRecord, now: Date) -> String {
    let minutes = max(0, Int(now.timeIntervalSince(session.createdAt) / 60))
    if minutes < 1 { return "Recorded just now" }
    if minutes < 60 { return "Recorded \(minutes)m ago" }
    let hours = minutes / 60
    if hours < 24 { return "Recorded \(hours)h ago" }
    return "Recorded \(hours / 24)d ago"
  }
}

enum LibraryFeed {
  static let catalogTypes: Set<LibraryAssetType> = [.release, .merch, .photo, .press]

  /// Filters assets for the vertical feed (JOV-3637).
  static func filtered(assets: [LibraryAsset], filter: LibraryFilter) -> [LibraryAsset] {
    switch filter {
    case .all:
      return assets
    case let .type(type):
      return assets.filter { $0.type == type }
    }
  }

  static func catalog(assets: [LibraryAsset], filter: LibraryFilter) -> [LibraryAsset] {
    let catalog = assets.filter { catalogTypes.contains($0.type) }
    return filtered(assets: catalog, filter: filter)
  }

  static func matching(_ assets: [LibraryAsset], query: String) -> [LibraryAsset] {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return assets }
    return assets.filter { $0.name.localizedCaseInsensitiveContains(trimmed) }
  }

  /// Script title + matching takes become one collection so raw clips
  /// never sit on the Catalog scroll.
  static func collections(from videos: [LibraryAsset]) -> [LibraryCollection] {
    let takes = videos.filter { $0.type == .video }
    var grouped: [String: [LibraryAsset]] = [:]
    var order: [String] = []
    for take in takes {
      let key = take.name
      if grouped[key] == nil {
        order.append(key)
        grouped[key] = []
      }
      grouped[key, default: []].append(take)
    }
    return order.map { name in
      let items = grouped[name] ?? []
      return LibraryCollection(id: "collection-\(name)", name: name, items: items)
    }
  }

  static func dailyVlogCollections(
    from videos: [LibraryAsset],
    calendar: Calendar = .current
  ) -> [LibraryCollection] {
    let takes = videos.compactMap { asset -> (date: Date, asset: LibraryAsset)? in
      guard asset.type == .video, asset.localVideoURL != nil,
        let recordedAt = asset.recordedAt else { return nil }
      return (recordedAt, asset)
    }.sorted { $0.date > $1.date }
    let grouped = Dictionary(grouping: takes) { calendar.startOfDay(for: $0.date) }

    let dayFormat = Date.FormatStyle(
      date: .long, time: .omitted, calendar: calendar, timeZone: calendar.timeZone
    )
    return grouped.keys.sorted(by: >).map { day in
      LibraryCollection(
        id: "vlog-day-\(day.timeIntervalSinceReferenceDate)",
        name: day.formatted(dayFormat),
        items: grouped[day, default: []].map { $0.asset }
      )
    }
  }

  static func matchingCollections(
    _ collections: [LibraryCollection],
    query: String
  ) -> [LibraryCollection] {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return collections }
    return collections.filter { collection in
      collection.name.localizedCaseInsensitiveContains(trimmed)
        || collection.items.contains { $0.name.localizedCaseInsensitiveContains(trimmed) }
    }
  }

  /// App Store "Drive streams" shot (JOV-4481): releases only, each with its
  /// smart link and visits. Fictional titles.
  static let storefrontReleaseAssets: [LibraryAsset] = [
    LibraryAsset(
      id: "lib-storefront-1",
      name: "Midnight Drive",
      type: .release,
      isPublic: true,
      coverURL: nil,
      liveStatLabel: "1.2k visits",
      publicURL: "https://jov.ie/a/midnight-drive"
    ),
    LibraryAsset(
      id: "lib-storefront-2",
      name: "Afterglow",
      type: .release,
      isPublic: true,
      coverURL: nil,
      liveStatLabel: "Out Aug 1",
      publicURL: "https://jov.ie/a/afterglow"
    ),
    LibraryAsset(
      id: "lib-storefront-3",
      name: "Low Tide",
      type: .release,
      isPublic: true,
      coverURL: nil,
      liveStatLabel: "860 visits",
      publicURL: "https://jov.ie/a/low-tide"
    ),
    LibraryAsset(
      id: "lib-storefront-4",
      name: "Paper Lanterns",
      type: .release,
      isPublic: true,
      coverURL: nil,
      liveStatLabel: "412 visits",
      publicURL: "https://jov.ie/a/paper-lanterns"
    ),
    LibraryAsset(
      id: "lib-storefront-5",
      name: "Summer Run (Live)",
      type: .release,
      isPublic: true,
      coverURL: nil,
      liveStatLabel: "298 visits",
      publicURL: "https://jov.ie/a/summer-run-live"
    ),
  ]

  /// Sample feed for UI tests and previews only. Never on a live launch.
  /// Smart links are not rows. Every catalog asset already carries `publicURL`.
  static let previewAssets: [LibraryAsset] = [
    LibraryAsset(
      id: "lib-release-midnight",
      name: "Midnight Drive",
      type: .release,
      isPublic: true,
      coverURL: nil,
      liveStatLabel: "1.2k visits",
      publicURL: "https://jov.ie/a/midnight-drive"
    ),
    LibraryAsset(
      id: "lib-merch-tee",
      name: "Tour Tee",
      type: .merch,
      isPublic: true,
      coverURL: nil,
      liveStatLabel: "84 orders",
      publicURL: "https://jov.ie/a/tour-tee"
    ),
    LibraryAsset(
      id: "lib-photo-stage",
      name: "Stage Still",
      type: .photo,
      isPublic: false,
      coverURL: nil,
      liveStatLabel: "Private",
      publicURL: nil
    ),
    LibraryAsset(
      id: "lib-press-kit",
      name: "Press Kit 2026",
      type: .press,
      isPublic: false,
      coverURL: nil,
      liveStatLabel: "3 assets",
      publicURL: nil
    ),
    LibraryAsset(
      id: "lib-release-afterglow",
      name: "Afterglow",
      type: .release,
      isPublic: true,
      coverURL: nil,
      liveStatLabel: "Out Aug 1",
      publicURL: "https://jov.ie/a/afterglow"
    ),
    LibraryAsset(
      id: "lib-merch-hoodie",
      name: "Summer Run Hoodie",
      type: .merch,
      isPublic: true,
      coverURL: nil,
      liveStatLabel: "31 orders",
      publicURL: "https://jov.ie/a/summer-run-hoodie"
    ),
    LibraryAsset(
      id: "lib-photo-tour",
      name: "Tour Visuals",
      type: .photo,
      isPublic: false,
      coverURL: nil,
      liveStatLabel: "12 photos",
      publicURL: nil
    ),
  ]
}
