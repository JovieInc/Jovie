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
