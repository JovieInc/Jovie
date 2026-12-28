import XCTest

final class PRVisualUITests: XCTestCase {
  override func setUpWithError() throws {
    try super.setUpWithError()
    let environment = ProcessInfo.processInfo.environment
    try XCTSkipUnless((environment["JOVIE_IOS_PR_VISUAL"] ?? environment["TEST_RUNNER_JOVIE_IOS_PR_VISUAL"]) == "1")
    continueAfterFailure = false
  }

  func testAudienceNumbers() {
    let app = launch("-ui-testing-audience")
    XCTAssertTrue(
      app.staticTexts["audience-highlights-hero-value"].waitForExistence(timeout: 8), app.debugDescription)
    XCTAssertTrue(app.otherElements["audience-chart"].exists, app.debugDescription)
    XCTAssertTrue(becomesHittable(app.buttons["audience-highlights-ask-jovie"]), app.debugDescription)
    XCTAssertTrue(app.buttons["Talk"].firstMatch.isHittable, app.debugDescription)
    capture("pr-visual-audience", app: app)
  }

  func testAudienceLoading() {
    let app = launch("-ui-testing-audience", extraArguments: ["-loading-audience"])
    XCTAssertTrue(app.otherElements["audience-loading"].waitForExistence(timeout: 8))
    XCTAssertFalse(app.staticTexts["audience-highlights-hero-value"].exists)
    XCTAssertFalse(app.buttons["audience-highlights-ask-jovie"].exists)
    capture("pr-visual-audience-loading", app: app)
  }

  func testAudienceNarrow() {
    let width = ["-profile-audience-375"]
    let loading = launch("-ui-testing-audience", extraArguments: width + ["-loading-audience"])
    let placeholder = loading.otherElements["audience-loading"]
    XCTAssertTrue(placeholder.waitForExistence(timeout: 8))
    XCTAssertEqual(placeholder.frame.width, 375, accuracy: 1)
    XCTAssertFalse(loading.otherElements["audience-chart"].exists)
    capture("pr-visual-audience-loading-375", app: loading)
    loading.terminate()

    let app = launch("-ui-testing-audience", extraArguments: width)
    let chart = app.otherElements["audience-chart"]
    XCTAssertTrue(chart.waitForExistence(timeout: 8))
    XCTAssertEqual(chart.frame.width, 375, accuracy: 1)
    XCTAssertTrue(becomesHittable(app.buttons["audience-highlights-ask-jovie"]))
    capture("pr-visual-audience-375", app: app)
  }

  func testAudienceLargeText() {
    let size = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
    let loading = launch("-ui-testing-audience", extraArguments: ["-loading-audience"] + size)
    XCTAssertTrue(loading.otherElements["audience-loading"].waitForExistence(timeout: 8))
    capture("pr-visual-audience-loading-large-text", app: loading)
    loading.terminate()
    let app = launch("-ui-testing-audience", extraArguments: size)
    XCTAssertTrue(
      app.staticTexts["audience-highlights-hero-value"].waitForExistence(timeout: 8), app.debugDescription)
    XCTAssertTrue(becomesHittable(app.buttons["audience-highlights-ask-jovie"]), app.debugDescription)
    capture("pr-visual-audience-large-text", app: app)
  }

  func testProfileLargeText() {
    captureProfile("large-text", arguments: [
      "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
    ])
  }

  func testProfileNarrow() {
    captureProfile("375", arguments: ["-profile-audience-375"])
  }

  private func captureProfile(_ size: String, arguments: [String]) {
    let app = launch("-ui-testing-ready", extraArguments: arguments)
    let open = app.buttons["Open Public Profile"]
    XCTAssertTrue(open.waitForExistence(timeout: 8))
    // At the largest text the button can sit under the docked bar.
    if !open.isHittable || open.frame.maxY > app.frame.maxY - 160 { app.swipeUp() }
    open.tap()
    let close = app.buttons["public-profile-browser-close"]
    XCTAssertTrue(close.waitForExistence(timeout: 8), "The page did not open.\n\(app.debugDescription)")
    XCTAssertTrue(
      app.staticTexts["public-profile-content-ready"].waitForExistence(timeout: 20),
      "The page did not finish loading.\n\(app.debugDescription)"
    )
    XCTAssertTrue(close.isHittable)
    // The page reports ready a moment before it paints.
    _ = app.webViews.staticTexts["Vela Juniper"].waitForExistence(timeout: 3)
    if size == "375" {
      XCTAssertEqual(app.webViews.firstMatch.frame.width, 375, accuracy: 1)
    }
    capture("pr-visual-profile-" + size, app: app)
  }

  func testLibraryRecordingDay() {
    let app = launch("-ui-testing-library")
    let collections = app.buttons["library-home-collections"]
    XCTAssertTrue(collections.waitForExistence(timeout: 8))
    collections.tap()

    let grouping = app.buttons["library-collection-grouping"]
    XCTAssertTrue(grouping.waitForExistence(timeout: 5))
    grouping.tap()

    let recordingDay = app.buttons["Recording day"]
    XCTAssertTrue(recordingDay.waitForExistence(timeout: 5))
    recordingDay.tap()

    let emptyState = app.staticTexts["Saved vlog takes appear here by recording day."]
    XCTAssertTrue(emptyState.waitForExistence(timeout: 5))
    capture("pr-visual-library-recording-day", app: app)
  }

  /// What a signed-in artist sees: no catalog source, so no sample items.
  func testLibraryWithoutCatalog() {
    let app = launch("-ui-testing-library", extraArguments: ["-ui-testing-library-no-catalog"])
    let collections = app.buttons["library-home-collections"]
    XCTAssertTrue(collections.waitForExistence(timeout: 8))
    XCTAssertTrue(collections.isSelected)
    XCTAssertFalse(app.buttons["library-home-catalog"].exists)
    XCTAssertFalse(app.staticTexts["Midnight Drive"].exists)
    XCTAssertTrue(app.staticTexts["Bring in your work"].waitForExistence(timeout: 5))
    capture("pr-visual-library-no-catalog", app: app)
  }

  func testEntityRail() {
    let app = launch("-ui-testing-chat-entity-fixture")
    let release = app.buttons["entity-chip-release-rel_1"].firstMatch
    XCTAssertTrue(release.waitForExistence(timeout: 8))
    release.tap()

    let done = app.buttons["shell-rail-done"]
    let ready = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "exists == true AND hittable == true"),
      object: done
    )
    XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 8), .completed)
    XCTAssertTrue(app.staticTexts["entity-sheet-title"].exists)
    XCTAssertFalse(app.descendants(matching: .any)["entity-sheet-stats"].exists)
    capture("pr-visual-entity-rail", app: app)
  }

  func testLibraryPhotos() {
    let app = launch("-ui-testing-library", extraArguments: ["-ui-testing-photo-fixture"])
    let switcher = app.buttons["library-home-photos"]
    XCTAssertTrue(switcher.waitForExistence(timeout: 8))
    switcher.tap()

    let card = app.descendants(matching: .any)["photo-swipe-card"].firstMatch
    XCTAssertTrue(card.waitForExistence(timeout: 8))
    XCTAssertTrue(app.staticTexts["1 of 2"].exists)
    capture("pr-visual-library-photos", app: app)
    card.swipeRight()
    XCTAssertTrue(app.staticTexts["2 of 2"].waitForExistence(timeout: 4))
    card.swipeLeft()

    let summary = app.staticTexts["1 new photo added to your queue"]
    XCTAssertTrue(summary.waitForExistence(timeout: 4))
    let undo = app.buttons["photo-swipe-undo"]
    XCTAssertTrue(undo.exists)
    undo.tap()
    XCTAssertTrue(app.staticTexts["2 of 2"].waitForExistence(timeout: 4))
    card.swipeLeft()
    XCTAssertTrue(summary.waitForExistence(timeout: 4))
    capture("pr-visual-library-photos-complete", app: app)
  }

  func testShell() {
    let app = launch("-ui-testing-chat")
    let drawer = app.buttons["Open navigation drawer"]
    XCTAssertTrue(drawer.waitForExistence(timeout: 8))
    drawer.tap()

    let home = app.buttons["shell-drawer-surface-shell-tab-chat"]
    XCTAssertTrue(home.waitForExistence(timeout: 5))
    XCTAssertTrue(home.isHittable)
    capture("pr-visual-shell", app: app)
  }

  func testCalendarEmpty() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-calendar", "-empty-calendar"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Nothing coming up"].waitForExistence(timeout: 8))
    XCTAssertTrue(app.buttons["calendar-ask-jovie"].isHittable)
    capture("pr-visual-empty-calendar", app: app)
  }

  func testCalendarFailure() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-calendar", "-failed-calendar"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Calendar didn’t load"].waitForExistence(timeout: 8))
    XCTAssertTrue(app.buttons["calendar-retry"].isHittable)
    capture("pr-visual-failed-calendar", app: app)
  }

  func testInboxEmpty() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-inbox", "-empty-inbox"]
    app.launch()
    XCTAssertTrue(app.staticTexts["That’s everything"].waitForExistence(timeout: 8))
    capture("pr-visual-empty-inbox", app: app)
  }

  func testAudienceEmpty() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-audience", "-empty-audience"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Nobody yet"].waitForExistence(timeout: 8))
    XCTAssertTrue(app.buttons["audience-open-card"].isHittable)
    capture("pr-visual-empty-audience", app: app)
  }

  func testMicrophoneOff() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-chat", "-microphone-off"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Jovie can’t hear you"].waitForExistence(timeout: 8))
    XCTAssertTrue(app.buttons["open-settings"].isHittable)
    let title = app.staticTexts["Jovie can’t hear you"].frame.midY / app.frame.height
    XCTAssertEqual(title, 0.62, accuracy: 0.03)
    capture("pr-visual-microphone-off", app: app)
  }

  func testLocked() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-chat", "-locked"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Locked"].waitForExistence(timeout: 8))
    XCTAssertTrue(app.buttons["biometric-unlock"].isHittable)
    XCTAssertTrue(app.buttons["biometric-logout"].isHittable)
    capture("pr-visual-locked", app: app)
  }

  func testFilmFailed() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-chat", "-film-failed"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Couldn’t find them"].waitForExistence(timeout: 8))
    XCTAssertTrue(app.buttons["film-retry"].isHittable)
    XCTAssertTrue(app.buttons["film-settings"].isHittable)
    capture("pr-visual-film-failed", app: app)
  }

  func testFilmTogether() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-chat", "-film-together"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Film together"].waitForExistence(timeout: 8))
    XCTAssertTrue(app.buttons["film-join"].isHittable)
    capture("pr-visual-film-together", app: app)
  }

  func testWorkEmpty() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-library", "-empty-work"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Bring in your work"].waitForExistence(timeout: 8))
    capture("pr-visual-empty-work", app: app)
  }

  func testSearchMiss() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-library", "-search-miss"]
    app.launch()
    let search = app.textFields["library-search"]
    XCTAssertTrue(search.waitForExistence(timeout: 8))
    search.tap()
    search.typeText("fery")
    XCTAssertTrue(app.staticTexts["Nothing matches “fery”"].waitForExistence(timeout: 8))
    capture("pr-visual-search-miss", app: app)
  }

  func testSettings() {
    let app = launch("-ui-testing-settings")
    let deleteAccount = app.descendants(matching: .any).matching(
      NSPredicate(format: "label == %@", "Delete Account")
    ).firstMatch
    XCTAssertTrue(
      deleteAccount.waitForExistence(timeout: 8),
      "Settings did not render the Delete Account row.\n\(app.debugDescription)"
    )
    capture("pr-visual-settings", app: app)
  }

  /// The numbers exist while the app is still fading in from its launch screen,
  /// when nothing can be tapped yet.
  private func becomesHittable(_ element: XCUIElement) -> Bool {
    let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == true"), object: element)
    return XCTWaiter.wait(for: [ready], timeout: 8) == .completed
  }

  private func launch(_ argument: String, extraArguments: [String] = []) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [argument] + extraArguments
    app.launch()
    return app
  }

  private func capture(_ name: String, app: XCUIApplication) {
    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = "iOS \(name)"
    attachment.lifetime = .keepAlways
    add(attachment)
  }
}
