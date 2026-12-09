import Foundation
import Testing
@testable import Jovie

struct LibraryFeedTests {
  @Test func savingAVlogLandsOnCollectionsNotCatalog() {
    #expect(LibraryLandingPolicy.defaultHome() == .catalog)
    #expect(LibraryLandingPolicy.homeAfterSavingVlog() == .collections)
  }

  @Test func homesAreCatalogCollectionsIdeasWithStableA11y() {
    #expect(LibraryHome.allCases.map(\.id) == ["catalog", "collections", "ideas", "photos"])
    #expect(LibraryHome.allCases.map(\.title) == ["Catalog", "Collections", "Ideas", "Photos"])
    #expect(LibraryHome.catalog.accessibilityIdentifier == "library-home-catalog")
    #expect(LibraryHome.collections.accessibilityIdentifier == "library-home-collections")
    #expect(LibraryHome.ideas.accessibilityIdentifier == "library-home-ideas")
  }

  @Test func controlHitFramesStayCanonicalWithoutEnlargingSearchVisual() {
    #expect(LibraryControlMetrics.minimumTouchTarget == JovieIconButtonStyle.targetSize)
    #expect(LibraryControlMetrics.minimumTouchTarget == 44)
    #expect(LibraryControlMetrics.searchVisualHeight == 36)
    #expect(LibraryControlMetrics.searchVisualHeight < LibraryControlMetrics.minimumTouchTarget)
  }

  @Test func surfaceIdentifierDoesNotClobberChildIdentifiers() {
    // The surface container must stay a passthrough container or its
    // identifier overwrites `library-home-*` / `library-search` and XCUITest
    // can no longer find the Catalog switcher (ci:2fa8414a).
    #expect(LibraryControlMetrics.accessibilityIdentifier == "library-surface")
    #expect(LibraryControlMetrics.requiresPassthroughAccessibilityContainer)
  }

  @Test func searchMatchesCatalogNameAndIgnoresTakes() {
    let hits = LibraryFeed.matching(LibraryFeed.previewAssets, query: "midnight")
    #expect(hits.map(\.id) == ["lib-release-midnight"])
    #expect(LibraryFeed.matching(LibraryFeed.previewAssets, query: "   ").count == LibraryFeed.previewAssets.count)
  }

  @Test func filterAllReturnsEveryAsset() {
    let assets = LibraryFeed.previewAssets
    #expect(LibraryFeed.filtered(assets: assets, filter: .all).count == assets.count)
  }

  @Test func filterByTypeNarrowsFeed() {
    let assets = LibraryFeed.previewAssets
    let releases = LibraryFeed.filtered(assets: assets, filter: .type(.release))
    #expect(releases.allSatisfy { $0.type == .release })
    #expect(releases.isEmpty == false)
  }

  @Test func filterChipsLeadWithAll() {
    #expect(LibraryFilter.catalogChips.first == .all)
    #expect(LibraryFilter.catalogChips.map(\.id) == ["all", "release", "merch", "press"])
    #expect(LibraryFilter.catalogChips.contains { $0.id == "smartLink" } == false)
  }

  @Test func catalogHidesVideosAndSmartLinkRows() {
    let mixed = LibraryFeed.previewAssets + [
      LibraryAsset(
        id: "vlog-ferry",
        name: "Ferry vlog",
        type: .video,
        isPublic: false,
        coverURL: nil,
        liveStatLabel: "Recorded just now",
        publicURL: nil
      ),
    ]
    let catalog = LibraryFeed.catalog(assets: mixed, filter: .all)
    #expect(catalog.allSatisfy { LibraryFeed.catalogTypes.contains($0.type) })
    #expect(catalog.contains { $0.id == "lib-release-midnight" })
    #expect(catalog.contains { $0.id == "vlog-ferry" } == false)
  }

  @Test func collectionsGroupTakesByScriptTitle() {
    let takes = [
      LibraryAsset(
        id: "a",
        name: "Ferry vlog",
        type: .video,
        isPublic: false,
        coverURL: nil,
        liveStatLabel: "now",
        publicURL: nil
      ),
      LibraryAsset(
        id: "b",
        name: "Ferry vlog",
        type: .video,
        isPublic: false,
        coverURL: nil,
        liveStatLabel: "now",
        publicURL: nil
      ),
      LibraryAsset(
        id: "c",
        name: "Studio dump",
        type: .video,
        isPublic: false,
        coverURL: nil,
        liveStatLabel: "now",
        publicURL: nil
      ),
    ]
    let grouped = LibraryFeed.collections(from: takes)
    #expect(grouped.count == 2)
    #expect(grouped[0].name == "Ferry vlog")
    #expect(grouped[0].count == 2)
    #expect(grouped[1].name == "Studio dump")
  }

  @Test func dailyVlogCollectionsGroupTakesByLocalDay() throws {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = try #require(TimeZone(secondsFromGMT: -8 * 60 * 60))
    let midnight = try #require(
      calendar.date(from: DateComponents(year: 2026, month: 12, day: 5))
    )

    func take(_ id: String, script: String, date: Date?, local: Bool = true) -> LibraryAsset {
      LibraryAsset(
        id: id,
        name: script,
        type: .video,
        isPublic: !local,
        coverURL: nil,
        liveStatLabel: "",
        publicURL: nil,
        localVideoURL: local ? URL(fileURLWithPath: "/tmp/\(id).mp4") : nil,
        recordedAt: date
      )
    }

    let groups = LibraryFeed.dailyVlogCollections(
      from: [
        take("previous", script: "Studio", date: midnight.addingTimeInterval(-1)),
        take("morning", script: "Studio", date: midnight),
        take("remote", script: "Public", date: midnight, local: false),
        take("later", script: "Ferry", date: midnight.addingTimeInterval(3600)),
        take("undated", script: "Old take", date: nil),
      ],
      calendar: calendar
    )
    #expect(groups.map { $0.items.map(\.id) } == [["later", "morning"], ["previous"]])
    #expect(LibraryFeed.matchingCollections(groups, query: "Ferry").map(\.id) == [groups[0].id])
    #expect(LibraryFeed.matchingCollections(groups, query: groups[0].name).count == 1)
  }

  @Test func emptyAssetsStayEmptyForEveryChip() {
    for chip in LibraryFilter.chips {
      #expect(LibraryFeed.filtered(assets: [], filter: chip).isEmpty)
    }
  }

  @Test func librarySurfacesOnlyCompletedVlogSessionsWithVideoOnDisk() throws {
    let root = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    defer { try? FileManager.default.removeItem(at: root) }
    let store = VlogSessionStore(rootURL: root)

    let (completed, completedVideoURL) = try store.create(
      scriptTitle: "Release day shout-out",
      scriptText: "hello artists"
    )
    FileManager.default.createFile(atPath: completedVideoURL.path, contents: Data([0x00]))
    var completedRecord = completed
    completedRecord.status = .completed
    try store.save(completedRecord)

    let (recording, _) = try store.create(scriptTitle: "In progress", scriptText: "still talking")
    let (missingFile, _) = try store.create(scriptTitle: "Lost file", scriptText: "gone")
    var missingFileRecord = missingFile
    missingFileRecord.status = .completed
    try store.save(missingFileRecord)

    let assets = LibraryVlogVideos.assets(
      from: store.recent(),
      store: store,
      now: completedRecord.createdAt.addingTimeInterval(90)
    )

    #expect(assets.count == 1)
    #expect(assets[0].id == "vlog-\(completedRecord.id.uuidString)")
    #expect(assets[0].name == "Release day shout-out")
    #expect(assets[0].type == .video)
    #expect(assets[0].isPublic == false)
    #expect(assets[0].localVideoURL == completedVideoURL)
    let savedRecord = try store.load(id: completedRecord.id)
    #expect(assets[0].recordedAt == savedRecord.createdAt)
    #expect(assets[0].liveStatLabel == "Recorded 1m ago")
    // Recording-in-progress sessions never surface.
    #expect(assets.contains { $0.id == "vlog-\(recording.id.uuidString)" } == false)
  }
}
