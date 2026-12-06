import Foundation
import Testing
@testable import Jovie

struct AppShellTabBarTests {
  @Test func accessibilityIDsAreStable() {
    #expect(AppShellTab.chat.accessibilityID == "shell-tab-chat")
    #expect(AppShellTab.library.accessibilityID == "shell-tab-library")
    #expect(AppShellTab.calendar.accessibilityID == "shell-tab-calendar")
    #expect(AppShellTab.inbox.accessibilityID == "shell-tab-inbox")
  }

  @Test func gesturePolicyNeverSwitchesTabsFromHorizontalSwipe() {
    #expect(AppShellGesturePolicy.shouldSwitchTabFromHorizontalSwipe() == false)
  }

  @Test func reduceMotionSkipsInteractiveRailProgress() {
    #expect(AppShellGesturePolicy.showsInteractiveRailProgress(reduceMotion: false))
    #expect(AppShellGesturePolicy.showsInteractiveRailProgress(reduceMotion: true) == false)
    #expect(
      AppShellGesturePolicy.effectiveReduceMotion(
        environmentValue: false,
        arguments: ["-ui-testing-reduce-motion"]
      )
    )
    #expect(
      AppShellGesturePolicy.effectiveReduceMotion(environmentValue: true, arguments: [])
    )
    #expect(
      AppShellGesturePolicy.effectiveReduceMotion(environmentValue: false, arguments: []) == false
    )
  }

  @Test func edgeRailDragLocksWhileComposerKeyboardIsVisible() {
    #expect(
      AppShellGesturePolicy.allowsEdgeRailDrag(
        reduceMotion: false,
        isKeyboardVisible: false,
        isShowingTalkOverlay: false,
        hasTeleprompterProposal: false
      )
    )
    #expect(
      AppShellGesturePolicy.allowsEdgeRailDrag(
        reduceMotion: false,
        isKeyboardVisible: true,
        isShowingTalkOverlay: false,
        hasTeleprompterProposal: false
      ) == false
    )
    #expect(
      AppShellGesturePolicy.allowsEdgeRailDrag(
        reduceMotion: true,
        isKeyboardVisible: false,
        isShowingTalkOverlay: false,
        hasTeleprompterProposal: false
      )
    )
    #expect(
      AppShellGesturePolicy.allowsEdgeRailDrag(
        reduceMotion: false,
        isKeyboardVisible: false,
        isShowingTalkOverlay: true,
        hasTeleprompterProposal: false
      ) == false
    )
    #expect(
      AppShellGesturePolicy.allowsEdgeRailDrag(
        reduceMotion: false,
        isKeyboardVisible: false,
        isShowingTalkOverlay: false,
        hasTeleprompterProposal: true
      ) == false
    )
  }

  @Test func rootDragsOpenBothPanes() {
    #expect(destination(x: 90, y: 8) == .sidebar)
    #expect(destination(x: -90, y: 8) == .rail)
  }

  @Test func pushedNavigationReservesRightwardDragsForBack() {
    #expect(destination(x: 90, y: 8, pushed: true) == nil)
    #expect(destination(x: -90, y: 8, pushed: true) == .rail)
  }

  @Test func openPanesCloseTowardMainContent() {
    #expect(destination(x: -90, y: 8, from: .sidebar) == AppShellOpenPane.none)
    #expect(destination(x: 90, y: 8, from: .rail) == AppShellOpenPane.none)
    #expect(destination(x: 90, y: 8, from: .sidebar) == nil)
    #expect(destination(x: -90, y: 8, from: .rail) == nil)
  }

  @Test(arguments: [AppShellOpenPane.none, .sidebar, .rail])
  func verticalDragsLeaveThePaneUnchanged(pane: AppShellOpenPane) {
    #expect(destination(x: 80, y: 90, from: pane) == nil)
    #expect(destination(x: -80, y: 90, from: pane) == nil)
  }

  @Test func paneCommitRequiresDistanceOrSameDirectionMomentum() {
    #expect(AppShellGesturePolicy.reachesPane(translationX: 73, predictedX: 73))
    #expect(AppShellGesturePolicy.reachesPane(translationX: -40, predictedX: -121))
    #expect(!AppShellGesturePolicy.reachesPane(translationX: 40, predictedX: -150))
    #expect(!AppShellGesturePolicy.reachesPane(translationX: -40, predictedX: 150))
    #expect(!AppShellGesturePolicy.reachesPane(translationX: 72, predictedX: 120))
  }

  @Test func horizontalSubviewOwnsGesturesStartedWithinItsFrame() {
    let frames = [CGRect(x: 20, y: 40, width: 100, height: 40)]
    let inside = CGPoint(x: 42, y: 50)
    let outside = CGPoint(x: 42, y: 90)
    #expect(AppShellGesturePolicy.isExcluded(startLocation: inside, frames: frames, pane: .none))
    #expect(!AppShellGesturePolicy.isExcluded(startLocation: outside, frames: frames, pane: .none))
    #expect(!AppShellGesturePolicy.isExcluded(startLocation: inside, frames: frames, pane: .sidebar))
    #expect(!AppShellGesturePolicy.isExcluded(startLocation: inside, frames: frames, pane: .rail))
  }

  private func destination(
    x: CGFloat,
    y: CGFloat,
    from pane: AppShellOpenPane = .none,
    pushed: Bool = false
  ) -> AppShellOpenPane? {
    AppShellGesturePolicy.destination(
      from: pane,
      hasPushedDestination: pushed,
      translation: CGSize(width: x, height: y)
    )
  }

  @Test func homeSurfaceIsChatWhenChatEnabled() {
    #expect(appShellHomeSurface(chatEnabled: true) == .chat)
    #expect(AppShellPanePolicy.homeSurface(chatEnabled: true) == .chat)
    #expect(appShellHomeSurface(chatEnabled: false) == .profile)
  }

  @Test func leadingSwipeOpensSidebarAndTrailingSwipeOpensRail() {
    #expect(AppShellPanePolicy.paneAfterLeadingSwipe(current: .none) == .sidebar)
    #expect(AppShellPanePolicy.paneAfterTrailingSwipe(current: .none) == .rail)
    #expect(AppShellPanePolicy.paneAfterLeadingSwipe(current: .rail) == .sidebar)
    #expect(AppShellPanePolicy.paneAfterTrailingSwipe(current: .sidebar) == .rail)
    #expect(AppShellPanePolicy.paneAfterDismiss() == .none)
  }

  @Test func sidebarOrdersCanonicalRootsWithWorkflowsUnderWork() {
    let destinations = AppShellPanePolicy.sidebarDestinations(
      chatEnabled: true,
      audienceEnabled: true
    )
    #expect(destinations == [.chat, .profile, .library, .inbox, .calendar, .audience])
    #expect(
      AppShellPanePolicy.sidebarDestinations(chatEnabled: false, audienceEnabled: false)
        == [.profile, .library, .inbox, .calendar]
    )
  }

  @Test func rootOntologyAndChildOwnershipAreStableAcrossGates() {
    #expect(AppShellPanePolicy.rootDestinations(chatEnabled: true, audienceEnabled: true)
      == [.chat, .profile, .library, .audience])
    #expect(AppShellPanePolicy.rootDestinations(chatEnabled: false, audienceEnabled: false)
      == [.profile, .library])
    #expect(AppShellPanePolicy.childDestinations(of: .library) == [.inbox, .calendar])
    for root in [AppShellTab.chat, .profile, .audience, .inbox, .calendar] {
      #expect(AppShellPanePolicy.childDestinations(of: root).isEmpty)
    }
    for chatEnabled in [true, false] {
      for audienceEnabled in [true, false] {
        let destinations = AppShellPanePolicy.sidebarDestinations(
          chatEnabled: chatEnabled, audienceEnabled: audienceEnabled
        )
        #expect(Set(destinations).count == destinations.count)
        #expect(destinations.contains(.chat) == chatEnabled)
        #expect(destinations.contains(.audience) == audienceEnabled)
      }
    }
    #expect(AppShellTab.chat.title == "Home")
    #expect(AppShellTab.profile.title == "Identity")
  }

  @Test func resolveInitialTabKeepsFixtureDestinationWhenChatEnabled() {
    #expect(resolveShellInitialTab(.library, chatEnabled: true) == .library)
    #expect(resolveShellInitialTab(.calendar, chatEnabled: true) == .calendar)
    #expect(resolveShellInitialTab(.inbox, chatEnabled: true) == .inbox)
  }

  @Test func resolveInitialTabFallsToProfileWhenChatDisabled() {
    #expect(resolveShellInitialTab(.library, chatEnabled: false) == .profile)
    #expect(resolveShellInitialTab(.chat, chatEnabled: false) == .profile)
  }
}

struct AppShellDrawerProfilePolicyTests {
  @Test func profileSurfaceAlwaysOpensDashboard() {
    #expect(AppShellDrawerProfilePolicy.profileSurfaceOpensDashboard())
  }

  @Test func accountHeaderOpensEmbeddedBrowserWhenURLExists() {
    #expect(
      AppShellDrawerProfilePolicy.accountHeaderOpensEmbeddedPublicProfile(
        publicProfileURL: "https://jov.ie/tim"
      )
    )
    #expect(
      AppShellDrawerProfilePolicy.accountHeaderOpensEmbeddedPublicProfile(
        publicProfileURL: nil
      ) == false
    )
    #expect(
      AppShellDrawerProfilePolicy.accountHeaderOpensEmbeddedPublicProfile(
        publicProfileURL: "https://jov.ie/app"
      ) == false
    )
  }
}

struct SharedPressFeedbackStyleTests {
  @Test func canonicalButtonStylesExposeTheirPressedStateAndTargetContracts() {
    #expect(JoviePillButtonStyle.pressedOpacity == 0.8)
    #expect(JovieIconButtonStyle.pressedOpacity == 0.72)
    #expect(JovieIconButtonStyle.targetSize == 44)
    #expect(JoviePressFeedbackButtonStyle.defaultPressedOpacity == 0.72)
  }
}

struct LibraryFeedTests {
  @Test func savingAVlogLandsOnCollectionsNotCatalog() {
    #expect(LibraryLandingPolicy.defaultHome() == .catalog)
    #expect(LibraryLandingPolicy.homeAfterSavingVlog() == .collections)
  }

  @Test func homesAreCatalogCollectionsIdeasWithStableA11y() {
    #expect(LibraryHome.allCases.map(\.id) == ["catalog", "collections", "ideas"])
    #expect(LibraryHome.allCases.map(\.title) == ["Catalog", "Collections", "Ideas"])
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

  @Test func emptyAssetsStayEmptyForEveryChip() {
    for chip in LibraryFilter.chips {
      #expect(LibraryFeed.filtered(assets: [], filter: chip).isEmpty)
    }
  }
}

struct LibraryItemScreenTests {
  @Test func catalogTapOpensDedicatedScreenNotSheet() {
    let asset = LibraryFeed.previewAssets[0]
    #expect(LibraryItemPresentationPolicy.presentation(for: asset) == .dedicatedScreen)
    #expect(LibraryItemPresentationPolicy.shouldOpenSheet(for: asset) == false)
    #expect(LibraryItemPresentationPolicy.usesExistingRails())
  }

  @Test func localVideoOpensDedicatedScreenNotPlayerSheet() {
    let asset = LibraryAsset(
      id: "vlog-ferry",
      name: "Ferry vlog",
      type: .video,
      isPublic: false,
      coverURL: nil,
      liveStatLabel: "Recorded just now",
      publicURL: nil,
      localVideoURL: URL(fileURLWithPath: "/tmp/ferry.mp4")
    )
    #expect(LibraryItemPresentationPolicy.presentation(for: asset) == .dedicatedScreen)
    #expect(LibraryItemPresentationPolicy.shouldOpenSheet(for: asset) == false)
  }

  @Test func itemScreenReusesExistingLeftAndRightPanes() {
    #expect(LibraryItemPresentationPolicy.usesExistingRails())
    #expect(AppShellPanePolicy.paneAfterLeadingSwipe(current: .none) == .sidebar)
    #expect(AppShellPanePolicy.paneAfterTrailingSwipe(current: .none) == .rail)
    #expect(AppShellPanePolicy.paneAfterDismiss() == .none)
  }

  @Test func entityMappingKeepsReleaseKindAndLabel() {
    let asset = LibraryFeed.previewAssets[0]
    let item = EntityContextItem.fromLibraryAsset(asset)
    #expect(item.kind == .release)
    #expect(item.entityID == "lib-release-midnight")
    #expect(item.label == "Midnight Drive")
    #expect(item.id == "release:lib-release-midnight")
  }

  @Test func merchMapsToTrackEntityWithoutInventingAKind() {
    let asset = LibraryFeed.previewAssets[1]
    let item = EntityContextItem.fromLibraryAsset(asset)
    #expect(asset.type == .merch)
    #expect(item.kind == .track)
    #expect(item.label == "Tour Tee")
  }

  @Test func accessibilityIdentifiersStayStable() {
    #expect(LibraryItemScreenMetrics.accessibilityIdentifier == "library-item-screen")
    #expect(LibraryItemScreenMetrics.backAccessibilityIdentifier == "library-item-back")
    #expect(LibraryItemScreenMetrics.titleAccessibilityIdentifier == "library-item-title")
    #expect(LibraryItemScreenMetrics.coverSize == 72)
    #expect(abs(LibraryItemScreenMetrics.videoAspect - (16.0 / 9.0)) < 0.000_001)
  }

  @Test func screenIdentifierDoesNotClobberChildIdentifiers() {
    // The screen container must stay a passthrough container or its
    // identifier propagates to the back button/title and XCUITest can no
    // longer find `library-item-back` (ci:901f6f5b1c61b0c7fd39).
    #expect(LibraryItemScreenMetrics.requiresPassthroughAccessibilityContainer)
  }
}

struct LibraryInboxCalendarLaunchModeTests {
  @Test func libraryArgumentsParseToLibraryFixtures() {
    #expect(LaunchMode.resolving(arguments: ["-ui-testing-library"], isXCTest: false) == .uiTestingLibrary)
    #expect(
      LaunchMode.resolving(arguments: ["-ui-testing-library-empty"], isXCTest: false)
        == .uiTestingLibraryEmpty
    )
    #expect(LaunchMode.uiTestingLibrary.defaultInitialTab == .library)
    #expect(LaunchMode.uiTestingLibraryEmpty.defaultInitialTab == .library)
    #expect(LaunchMode.uiTestingLibrary.usesEmptyLibraryPreview == false)
    #expect(LaunchMode.uiTestingLibraryEmpty.usesEmptyLibraryPreview)
  }

  @Test func inboxArgumentsParseToInboxFixtures() {
    #expect(LaunchMode.resolving(arguments: ["-ui-testing-inbox"], isXCTest: false) == .uiTestingInbox)
    #expect(
      LaunchMode.resolving(arguments: ["-ui-testing-inbox-offline"], isXCTest: false)
        == .uiTestingInboxOffline
    )
    #expect(LaunchMode.uiTestingInbox.defaultInitialTab == .inbox)
    #expect(LaunchMode.uiTestingInboxOffline.defaultInitialTab == .inbox)
    #expect(LaunchMode.uiTestingInbox.usesLiveAuth == false)
    #expect(LaunchMode.uiTestingInboxOffline.usesLiveAuth == false)
    #expect(
      LaunchMode.resolving(arguments: ["-ui-testing-inbox-loading"], isXCTest: false)
        == .uiTestingInboxLoading
    )
    #expect(LaunchMode.uiTestingInboxLoading.defaultInitialTab == .inbox)
    #expect(LaunchMode.uiTestingInboxLoading.holdsActionLoopLoading)
    #expect(LaunchMode.uiTestingInbox.holdsActionLoopLoading == false)
  }

  @Test func calendarArgumentsParseToCalendarFixtures() {
    #expect(
      LaunchMode.resolving(arguments: ["-ui-testing-calendar"], isXCTest: false)
        == .uiTestingCalendar
    )
    #expect(
      LaunchMode.resolving(arguments: ["-ui-testing-calendar-offline"], isXCTest: false)
        == .uiTestingCalendarOffline
    )
    #expect(LaunchMode.uiTestingCalendar.defaultInitialTab == .calendar)
    #expect(LaunchMode.uiTestingCalendarOffline.defaultInitialTab == .calendar)
    #expect(
      LaunchMode.resolving(arguments: ["-ui-testing-calendar-loading"], isXCTest: false)
        == .uiTestingCalendarLoading
    )
    #expect(LaunchMode.uiTestingCalendarLoading.defaultInitialTab == .calendar)
    #expect(LaunchMode.uiTestingCalendarLoading.holdsActionLoopLoading)
  }
}

struct EntityContextTests {
  @Test func entityIDIsStableKindPlusID() {
    let item = EntityContextItem(kind: .release, entityID: "rel_1", label: "Midnight Drive")
    #expect(item.id == "release:rel_1")
    #expect(item.kindTitle == "Release")
    #expect(item.publicURL.contains("rel_1"))
  }

  @Test func statsSnapshotIsDeterministicForSameID() {
    let item = EntityContextItem(kind: .track, entityID: "trk_42", label: "Demo")
    let a = EntityContextStats.snapshot(for: item)
    let b = EntityContextStats.snapshot(for: item)
    #expect(a == b)
  }
}
