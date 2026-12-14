import XCTest

final class VlogCollaborationUITests: XCTestCase {
  func testVlogCollaborationOpensWithInviteAndJoinActions() {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-chat", "-ui-testing-allow-exit"]
    app.launch()

    let actions = app.buttons["shell-actions-menu"]
    XCTAssertTrue(actions.waitForExistence(timeout: 8))
    actions.tap()

    let collaboration = app.descendants(matching: .any)["shell-vlog-collaboration"]
    XCTAssertTrue(collaboration.waitForExistence(timeout: 3))
    collaboration.tap()

    XCTAssertTrue(app.buttons["Invite Nearby Collaborator"].waitForExistence(timeout: 3))
    XCTAssertTrue(app.buttons["Join Nearby Vlog"].exists)
    XCTAssertFalse(app.buttons["Accept Join Request"].exists)

    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = "iOS pr-visual-vlog-collaboration"
    attachment.lifetime = .keepAlways
    add(attachment)

    app.navigationBars["Vlog Collaboration"].buttons["Done"].tap()
    XCTAssertTrue(app.textFields["chat-composer-input"].waitForExistence(timeout: 3))
  }
}
