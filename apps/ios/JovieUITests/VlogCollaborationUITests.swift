import XCTest

final class VlogCollaborationUITests: XCTestCase {
  func testPromptControlsFitPhone() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-chat", "-ui-testing-teleprompter", "-prompt-preview"]
    app.launch()
    XCTAssertTrue(app.buttons["teleprompter-close"].waitForExistence(timeout: 5))
    capture("prompt-controls")
    XCTAssertTrue(app.buttons["Start recording"].isHittable)
    for id in ["header-close", "overlay-toggle", "content-script", "content-prompt",
               "feedback-useful", "feedback-notUseful", "sheet-script-mode", "sheet-peek", "grid-toggle", "close"] {
      let button = app.buttons["teleprompter-\(id)"]
      XCTAssertTrue(button.isHittable, id)
      XCTAssertTrue(app.frame.insetBy(dx: 12, dy: 0).contains(button.frame), "\(id): \(button.frame)")
    }
  }

  func testWorkflowLastRowPortrait() {
    checkWorkflowLastRow(landscape: false)
  }

  func testWorkflowLastRowLandscape() {
    checkWorkflowLastRow(landscape: true)
  }

  private func checkWorkflowLastRow(landscape: Bool) {
    let app = launchChat()
    defer { XCUIDevice.shared.orientation = .portrait }
    if landscape { XCUIDevice.shared.orientation = .landscapeLeft }
    XCTAssertEqual(app.frame.width > app.frame.height, landscape)
    app.buttons["Open workflow sheet"].tap()
    let last = app.buttons["Lyric video"]
    XCTAssertTrue(last.waitForExistence(timeout: 5))
    if landscape {
      capture("workflow-landscape-top")
      app.buttons["Make merch"].swipeUp()
    }
    capture(landscape ? "workflow-landscape" : "workflow-portrait")
    if !landscape {
      let header = app.staticTexts["Start a workflow"]
      let sheet = app.scrollViews.containing(.staticText, identifier: "Start a workflow").firstMatch
      XCTAssertEqual(app.buttons.matching(identifier: "Sheet Grabber").count, 1)
      XCTAssertLessThanOrEqual(header.frame.minY - sheet.frame.minY, 24, "No second handle above the title")
      XCTAssertTrue(header.isHittable)
      XCTAssertLessThan(header.frame.maxY, app.buttons["Make merch"].frame.minY)
    }
    for button in [last, app.buttons["Release campaign"]] {
      XCTAssertTrue(button.isHittable)
      XCTAssertLessThanOrEqual(button.frame.maxY, app.frame.maxY - 24)
    }
  }

  private func launchChat() -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-chat"]
    app.launch()
    XCTAssertTrue(app.textFields["chat-composer-input"].waitForExistence(timeout: 8))
    return app
  }

  private func capture(_ name: String) {
    let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    attachment.name = "iOS \(name)"
    attachment.lifetime = .keepAlways
    add(attachment)
  }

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
