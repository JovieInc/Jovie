import XCTest

final class VlogCollaborationUITests: XCTestCase {
  func testPromptControlsFitPhone() {
    checkControlsFitPhone(script: false)
  }

  func testScriptControlsFitPhone() {
    checkControlsFitPhone(script: true)
  }

  private func checkControlsFitPhone(script: Bool) {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-chat", "-ui-testing-teleprompter", "-prompt-preview"]
    app.launch()
    XCTAssertTrue(app.buttons["teleprompter-close"].waitForExistence(timeout: 5))
    if script {
      app.buttons["teleprompter-content-script"].tap()
      XCTAssertTrue(app.buttons["teleprompter-edit"].waitForExistence(timeout: 5))
    }
    capture(script ? "script-controls" : "prompt-controls")
    XCTAssertTrue(app.buttons["Start recording"].isHittable)
    let mode = script
      ? ["edit", "mode-toggle", "speed-toggle"]
      : ["feedback-useful", "feedback-notUseful", "sheet-script-mode"]
    for id in ["header-close", "overlay-toggle", "content-script", "content-prompt",
               "sheet-peek", "grid-toggle", "close"] + mode {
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

  func testLandscapeWorkflowClose() {
    defer { XCUIDevice.shared.orientation = .portrait }
    XCUIDevice.shared.orientation = .landscapeLeft
    let app = launchChat()
    XCTAssertGreaterThan(app.frame.width, app.frame.height)
    let open = app.buttons["Open workflow sheet"]
    open.tap()
    let title = app.staticTexts["Start a workflow"]
    XCTAssertTrue(title.waitForExistence(timeout: 5))
    capture("workflow-close")
    let close = app.buttons["Close"]
    guard close.isHittable else { return XCTFail("Missing visible Close button") }
    XCTAssertEqual(close.label, "Close")
    XCTAssertEqual(close.frame.width, 44, accuracy: 1)
    XCTAssertEqual(close.frame.height, 44, accuracy: 1)
    XCTAssertEqual(close.frame.midY, title.frame.midY, accuracy: 1)
    XCTAssertEqual(close.frame.maxX, app.buttons["Smart link"].frame.maxX, accuracy: 1)
    close.tap()
    XCTAssertTrue(title.waitForNonExistence(timeout: 3))
    XCTAssertTrue(open.isHittable)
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
      XCTAssertFalse(app.buttons["Close"].exists)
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
