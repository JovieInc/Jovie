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

  @Test func libraryPanOnlyBeginsForInwardHorizontalEdgeTouches() {
    func begins(_ startX: CGFloat, _ dx: CGFloat, _ dy: CGFloat = 0) -> Bool {
      AppShellGesturePolicy.isInwardLibraryPan(
        startX: startX, width: 402, delta: CGPoint(x: dx, y: dy)
      )
    }

    #expect(begins(8, 18))
    #expect(begins(394, -18))
    #expect(!begins(8, -18))
    #expect(!begins(394, 18))
    #expect(!begins(8, 10, 20))
    #expect(!begins(394, 0, 30))
    #expect(!begins(44, 120))
    #expect(!begins(358, -120))
    #expect(!begins(120, 240))
    #expect(!begins(280, -240))
  }

  @Test func leftEdgeOpenRecognizesLeadingEdgeDrag() {
    #expect(
      AppShellGesturePolicy.isLeftEdgeOpen(startX: 12, translationX: 90, predictedX: 100)
    )
    #expect(
      AppShellGesturePolicy.isLeftEdgeOpen(startX: 80, translationX: 90, predictedX: 100)
        == false
    )
  }

  @Test func chatHomeLeadingPanOpensSidebarFromTheCenter() {
    #expect(AppShellGesturePolicy.allowsFullWidthRailSwipe(selectedTab: .chat))
    #expect(AppShellGesturePolicy.allowsFullWidthRailSwipe(selectedTab: .inbox) == false)
    #expect(
      AppShellGesturePolicy.isLeadingSwipeOpen(
        selectedTab: .chat,
        startX: 200,
        translationX: 90,
        predictedX: 130,
        translationY: 8
      )
    )
    #expect(
      AppShellGesturePolicy.isLeadingSwipeOpen(
        selectedTab: .inbox,
        startX: 200,
        translationX: 90,
        predictedX: 130,
        translationY: 8
      ) == false
    )
    #expect(
      AppShellGesturePolicy.isLeadingSwipeOpen(
        selectedTab: .chat,
        startX: 200,
        translationX: 90,
        predictedX: 130,
        translationY: 140
      ) == false
    )
  }

  @Test func chatHomeTrailingPanOpensRightRailFromTheCenter() {
    #expect(
      AppShellGesturePolicy.isTrailingSwipeOpen(
        selectedTab: .chat,
        startX: 200,
        containerWidth: 400,
        translationX: -90,
        predictedX: -130,
        translationY: 6
      )
    )
    #expect(
      AppShellGesturePolicy.isTrailingSwipeOpen(
        selectedTab: .library,
        startX: 200,
        containerWidth: 400,
        translationX: -90,
        predictedX: -130,
        translationY: 6
      ) == false
    )
  }

  @Test func inboxKeepsEdgeOnlyRailDrags() {
    #expect(
      AppShellGesturePolicy.shouldFollowLeadingDrag(
        selectedTab: .inbox,
        startX: 12,
        translationX: 40,
        translationY: 4
      )
    )
    #expect(
      AppShellGesturePolicy.shouldFollowLeadingDrag(
        selectedTab: .inbox,
        startX: 80,
        translationX: 40,
        translationY: 4
      ) == false
    )
    #expect(
      AppShellGesturePolicy.shouldFollowTrailingDrag(
        selectedTab: .inbox,
        startX: 320,
        containerWidth: 400,
        translationX: -40,
        translationY: 4
      ) == false
    )
    #expect(
      AppShellGesturePolicy.shouldFollowTrailingDrag(
        selectedTab: .inbox,
        startX: 380,
        containerWidth: 400,
        translationX: -40,
        translationY: 4
      )
    )
  }

  @Test func chatHomeFollowsFullWidthHorizontalDrags() {
    #expect(
      AppShellGesturePolicy.shouldFollowLeadingDrag(
        selectedTab: .chat,
        startX: 200,
        translationX: 40,
        translationY: 4
      )
    )
    #expect(
      AppShellGesturePolicy.shouldFollowLeadingDrag(
        selectedTab: .chat,
        startX: 200,
        translationX: 40,
        translationY: 35
      ) == false
    )
    #expect(
      AppShellGesturePolicy.isLeadingSwipeOpen(
        selectedTab: .chat,
        startX: 200,
        translationX: 40,
        predictedX: 40,
        translationY: 35
      ) == false
    )
    #expect(
      AppShellGesturePolicy.shouldFollowTrailingDrag(
        selectedTab: .chat,
        startX: 200,
        containerWidth: 400,
        translationX: -40,
        translationY: 4
      )
    )
    #expect(
      AppShellGesturePolicy.shouldFollowTrailingDrag(
        selectedTab: .chat,
        startX: 200,
        containerWidth: 400,
        translationX: -18,
        translationY: 40
      ) == false
    )
  }

  @Test func directionReversalCannotCommitTheOppositeRail() {
    #expect(
      AppShellGesturePolicy.isLeadingSwipeOpen(
        selectedTab: .chat,
        startX: 200,
        translationX: -12,
        predictedX: 180,
        translationY: 2
      ) == false
    )
    #expect(
      AppShellGesturePolicy.isTrailingSwipeOpen(
        selectedTab: .chat,
        startX: 200,
        containerWidth: 400,
        translationX: 12,
        predictedX: -180,
        translationY: 2
      ) == false
    )
  }

  @Test func subviewExclusionOnlyAppliesToClosedChatAndWork() {
    #expect(
      AppShellGesturePolicy.appliesSubviewExclusion(
        selectedTab: .chat,
        isShowingDrawer: false,
        isShowingRightRail: false
      )
    )
    // Work hosts the photo swipe deck, which owns its horizontal swipes.
    #expect(
      AppShellGesturePolicy.appliesSubviewExclusion(
        selectedTab: .library,
        isShowingDrawer: false,
        isShowingRightRail: false
      )
    )
    #expect(
      AppShellGesturePolicy.appliesSubviewExclusion(
        selectedTab: .calendar,
        isShowingDrawer: false,
        isShowingRightRail: false
      ) == false
    )
    #expect(
      AppShellGesturePolicy.appliesSubviewExclusion(
        selectedTab: .library,
        isShowingDrawer: true,
        isShowingRightRail: false
      ) == false
    )
    #expect(
      AppShellGesturePolicy.appliesSubviewExclusion(
        selectedTab: .chat,
        isShowingDrawer: true,
        isShowingRightRail: false
      ) == false
    )
    #expect(
      AppShellGesturePolicy.appliesSubviewExclusion(
        selectedTab: .chat,
        isShowingDrawer: false,
        isShowingRightRail: true
      ) == false
    )
  }

  @Test func rightEdgeOpenRecognizesTrailingEdgeDrag() {
    #expect(
      AppShellGesturePolicy.isRightEdgeOpen(
        startX: 390,
        containerWidth: 400,
        translationX: -90,
        predictedX: -130
      )
    )
    #expect(
      AppShellGesturePolicy.isRightEdgeOpen(
        startX: 200,
        containerWidth: 400,
        translationX: -90,
        predictedX: -130
      ) == false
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
    #expect(item.serverAddress == nil)
    #expect(!item.offersCopyLink)
  }
}

struct EntityContextLinkTests {
  @Test func copiesServerAddressVerbatim() throws {
    let address = "https://jov.ie/l/night-ferry?utm_source=instagram"
    let item = EntityContextItem(
      kind: .release, entityID: "rel_1", label: "Night Ferry", serverAddress: address
    )
    #expect(item.offersCopyLink)
    let copied = try #require(item.copyLinkAddress)
    #expect(copied == address)
    #expect(!copied.contains("/e/"))
  }

  @Test func missingAddressHidesCopyLink() {
    let item = EntityContextItem(kind: .track, entityID: "trk_1", label: "Night Ferry")
    #expect(item.copyLinkAddress == nil)
    #expect(!item.offersCopyLink)
  }

  @Test func blankAddressHidesCopyLink() {
    let item = EntityContextItem(
      kind: .track, entityID: "trk_1", label: "Night Ferry", serverAddress: " \t\n "
    )
    #expect(item.copyLinkAddress == nil)
    #expect(!item.offersCopyLink)
  }

  @Test func sheetOmitsFabricatedLinksAndPublicToggle() throws {
    let sourceURL = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .appendingPathComponent("Jovie/Features/AppShell/EntityContextSheet.swift")
    let source = try String(contentsOf: sourceURL, encoding: .utf8)
    #expect(!source.contains("/e/"))
    #expect(!source.contains("entity-sheet-public-toggle"))
  }
}

/// A real artist must never see sample content (JOV-17976). `allCases` keeps a
/// newly added live mode inside this check.
struct LaunchFixtureTests {
  @Test func liveLaunchesNeverShowSampleContent() {
    let live = LaunchMode.allCases.filter(\.usesLiveAuth)
    #expect(live.contains(.live))
    #expect(LaunchMode.resolving(arguments: [], isXCTest: false) == .live)

    for mode in live {
      #expect(LaunchFixtures.library(for: mode, arguments: []) == nil)
      #expect(LaunchFixtures.audience(for: mode) == .idle)
      #expect(LaunchFixtures.calendar(for: mode) == nil)
      #expect(LaunchFixtures.inbox(for: mode) == nil)
      #expect(LaunchFixtures.usesActionLoops(for: mode) == false)
    }
  }

  @Test func uiTestLaunchesKeepTheirFixtures() {
    #expect(LaunchFixtures.library(for: .uiTestingLibrary, arguments: []) == LibraryFeed.previewAssets)
    #expect(LaunchFixtures.library(for: .uiTestingLibraryEmpty, arguments: []) == [])
    #expect(
      LaunchFixtures.library(for: .uiTestingStorefrontReleases, arguments: [])
        == LibraryFeed.storefrontReleaseAssets
    )
    #expect(
      LaunchFixtures.library(
        for: .uiTestingLibrary, arguments: [LaunchFixtures.noCatalogArgument]
      ) == nil
    )
    #expect(LaunchFixtures.audience(for: .uiTestingAudience) == .loaded(.preview))
    #expect(LaunchFixtures.calendar(for: .uiTestingCalendar) == .preview)
    #expect(LaunchFixtures.calendar(for: .uiTestingCalendarLoading) == nil)
    #expect(LaunchFixtures.inbox(for: .uiTestingInbox) == .preview)
  }

  @Test func workOpensOnTheArtistsOwnTakesWithoutACatalog() {
    #expect(LibraryHome.available(hasCatalog: false) == [.collections, .ideas, .photos])
    #expect(LibraryHome.available(hasCatalog: true) == LibraryHome.allCases)
    #expect(LibraryLandingPolicy.defaultHome().resolved(hasCatalog: false) == .collections)
    #expect(LibraryHome.catalog.resolved(hasCatalog: true) == .catalog)
    #expect(LibraryHome.photos.resolved(hasCatalog: false) == .photos)
  }
}
