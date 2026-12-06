import XCTest

final class PRVisualUITests: XCTestCase {
  override func setUpWithError() throws {
    try super.setUpWithError()
    let environment = ProcessInfo.processInfo.environment
    try XCTSkipUnless((environment["JOVIE_IOS_PR_VISUAL"] ?? environment["TEST_RUNNER_JOVIE_IOS_PR_VISUAL"]) == "1")
    continueAfterFailure = false
  }

  func testLibraryPhotos() {
    let app = launch("-ui-testing-library")
    let switcher = app.buttons["library-home-photos"]
    XCTAssertTrue(switcher.waitForExistence(timeout: 8))
    switcher.tap()

    let photos = app.descendants(matching: .any)["photo-swipe"].firstMatch
    let access = app.buttons["photo-swipe-action"]
    XCTAssertTrue(photos.waitForExistence(timeout: 5))
    XCTAssertTrue(access.waitForExistence(timeout: 5))
    XCTAssertTrue(access.isHittable)
    XCTAssertEqual(access.label, "Allow Photos")
    capture("pr-visual-library-photos", app: app)
  }

  func testEntityRail() {
    let app = launch("-ui-testing-library")
    let release = app.descendants(matching: .any)["library-asset-lib-release-midnight"].firstMatch
    XCTAssertTrue(release.waitForExistence(timeout: 8))
    release.tap()

    let detail = app.buttons["library-item-back"]
    XCTAssertTrue(detail.waitForExistence(timeout: 5))
    let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.42))
    let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.42))
    start.press(forDuration: 0.05, thenDragTo: end)

    let rail = app.descendants(matching: .any)["shell-right-rail"].firstMatch
    let title = rail.staticTexts["Midnight Drive"]
    XCTAssertTrue(title.waitForExistence(timeout: 5))
    XCTAssertTrue(title.isHittable)
    XCTAssertFalse(rail.descendants(matching: .any)["entity-sheet-stats"].exists)
    capture("pr-visual-entity-rail", app: app)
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

  private func launch(_ argument: String) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [argument, "-ui-testing-allow-exit"]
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
