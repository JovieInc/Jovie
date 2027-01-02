import XCTest

/// The shared login on its test launch, before it becomes the live screen.
final class LoginUITests: XCTestCase {
  override func setUp() {
    super.setUp()
    continueAfterFailure = false
  }

  func testLoginRestingScreenOffersEveryMethod() {
    let app = launchLogin()
    let google = app.buttons["login-google"]
    let apple = app.buttons["login-apple"]
    let email = app.buttons["login-email"]

    for row in [google, apple, email] {
      XCTAssertTrue(row.isHittable)
      XCTAssertGreaterThanOrEqual(row.frame.height, 44)
    }
    XCTAssertEqual(apple.frame.minY - google.frame.minY, 44, accuracy: 0.5)
    XCTAssertEqual(email.frame.minY - apple.frame.minY, 44, accuracy: 0.5)
    XCTAssertEqual(app.staticTexts["login-title"].frame.minY, app.frame.height - 276, accuracy: 1)
    XCTAssertTrue(app.descendants(matching: .any)["login-trouble"].exists)
    XCTAssertTrue(app.links["Terms"].exists)
    XCTAssertTrue(app.links["Privacy Policy"].exists)
    XCTAssertFalse(app.textFields["login-email-field"].exists)
    attachScreenshot(named: "login-rest", app: app)

    google.tap()
    XCTAssertEqual(app.staticTexts["login-last-request"].label, "google")
    apple.tap()
    XCTAssertEqual(app.staticTexts["login-last-request"].label, "apple")
  }

  func testLoginEmailStepRisesAsOnePieceAndBackReturns() {
    let app = launchLogin()
    let title = app.staticTexts["login-title"]
    let restingTitle = title.frame

    app.buttons["login-email"].tap()
    let field = app.textFields["login-email-field"]
    XCTAssertTrue(field.waitForExistence(timeout: 3))
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5), "One tap must open the keyboard")
    let settled = XCTNSPredicateExpectation(
      predicate: NSPredicate { _, _ in title.frame.minY < restingTitle.minY - 100 }, object: nil
    )
    XCTAssertEqual(XCTWaiter.wait(for: [settled], timeout: 3), .completed)
    let send = app.buttons["login-send-code"]
    XCTAssertEqual(title.frame.size, restingTitle.size)
    XCTAssertLessThan(send.frame.maxY, app.keyboards.firstMatch.frame.minY)
    XCTAssertFalse(app.buttons["login-google"].exists)
    XCTAssertGreaterThanOrEqual(app.buttons["login-back"].frame.height, 44)
    attachScreenshot(named: "login-email", app: app)

    let raisedTitle = title.frame
    app.typeText("mara")
    send.tap()
    XCTAssertEqual(app.staticTexts["login-status"].label, "Enter a valid email address.")
    XCTAssertEqual(title.frame, raisedTitle, "An error must not move the form")
    attachScreenshot(named: "login-email-error", app: app)
    app.typeText("@example.com")
    send.tap()
    XCTAssertEqual(app.staticTexts["login-last-request"].label, "email(\"mara@example.com\")")

    app.buttons["login-back"].tap()
    XCTAssertTrue(app.buttons["login-email"].waitForExistence(timeout: 3))
    let returned = XCTNSPredicateExpectation(
      predicate: NSPredicate { _, _ in abs(title.frame.minY - restingTitle.minY) < 0.5 }, object: nil
    )
    XCTAssertEqual(XCTWaiter.wait(for: [returned], timeout: 3), .completed)
    XCTAssertFalse(field.exists)
  }

  func testLoginStatusStatesNeverMoveTheRows() {
    let restingRow = launchLogin().buttons["login-google"].frame
    let states = [
      ("error", "Couldn't finish sign-in. Try again.", true),
      ("opening", "Opening Browser...", false),
      ("unavailable", "Sign-in is unavailable. Install the latest build.", false),
    ]
    for (state, message, acceptsTaps) in states {
      let app = launchLogin(arguments: ["-ui-testing-login-\(state)"])
      XCTAssertEqual(app.staticTexts["login-status"].label, message)
      XCTAssertEqual(app.buttons["login-google"].frame, restingRow)
      XCTAssertEqual(app.buttons["login-google"].isEnabled, acceptsTaps)
      attachScreenshot(named: "login-\(state)", app: app)
    }
  }

  func testLoginLargestTextKeepsEveryControlReachable() {
    let app = launchLogin(arguments: [
      "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
    ])
    attachScreenshot(named: "login-largest-text", app: app)
    let email = app.buttons["login-email"]
    for _ in 0..<4 where !email.isHittable { app.swipeUp() }
    XCTAssertTrue(email.isHittable)
    email.tap()
    XCTAssertTrue(app.textFields["login-email-field"].waitForExistence(timeout: 3))
    attachScreenshot(named: "login-largest-text-email", app: app)
    let send = app.buttons["login-send-code"]
    for _ in 0..<4 where !send.isHittable { app.scrollViews.firstMatch.swipeUp() }
    XCTAssertTrue(send.isHittable)
  }

  func testEditingHandleClearsSubmissionError() {
    let app = filledProfile()
    let error = submitProfile(app)
    let handle = app.textFields["profile-completion-handle"]
    handle.tap()
    handle.typeText("2")
    app.swipeDown()
    attachScreenshot(named: "edited-handle", app: app)
    XCTAssertTrue(error.waitForNonExistence(timeout: 2))
  }

  func testProfileDraftSurvivesInbox() {
    let app = filledProfile()
    let name = app.textFields["profile-completion-display-name"]
    let menu = app.buttons["Open navigation drawer"]
    menu.tap()
    app.buttons["shell-drawer-surface-shell-tab-inbox"].tap()
    XCTAssertTrue(name.waitForNonExistence(timeout: 3))
    menu.tap()
    app.buttons["shell-drawer-surface-shell-tab-profile"].tap()
    XCTAssertTrue(name.waitForExistence(timeout: 3))
    attachScreenshot(named: "returned-profile", app: app)
    XCTAssertEqual(name.value as? String, "Mara Vale")
    XCTAssertEqual(app.textFields["profile-completion-handle"].value as? String, "maravale")
  }

  func testWaitlistExplanationWraps() {
    let app = launchSignup("-ui-testing-waitlist-pending")
    let message = app.staticTexts["This account doesn't have access yet. You can use a different account instead."]
    XCTAssertTrue(message.waitForExistence(timeout: 5))
    attachScreenshot(named: "waitlist-message", app: app)
    XCTAssertGreaterThan(message.frame.height, 35)
    XCTAssertLessThan(message.frame.maxY, app.buttons["waitlist-use-different-account"].frame.minY)
  }

  func testLargestTextProfileErrorWraps() {
    let app = filledProfile(largestText: true)
    let error = submitProfile(app)
    attachScreenshot(named: "large-profile-error", app: app)
    XCTAssertGreaterThan(error.frame.height, 100)
    XCTAssertLessThan(error.frame.maxY, app.buttons["profile-completion-submit"].frame.minY)
  }

  func testLargestTextContinueGrowsWithLabel() {
    let app = launchSignup("-ui-testing-signed-out", largestText: true)
    let button = app.buttons["Continue to Jovie"]
    XCTAssertTrue(button.waitForExistence(timeout: 5))
    attachScreenshot(named: "large-continue", app: app)
    XCTAssertGreaterThan(button.frame.height, 60)
    XCTAssertTrue(button.isHittable)
  }

  private func launchSignup(_ mode: String, largestText: Bool = false) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [mode, "-ui-testing-allow-exit"]
    if largestText {
      app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
    }
    app.launch()
    return app
  }

  private func filledProfile(largestText: Bool = false) -> XCUIApplication {
    let app = launchSignup("-ui-testing-needs-onboarding", largestText: largestText)
    let name = app.textFields["profile-completion-display-name"]
    XCTAssertTrue(name.waitForExistence(timeout: 5))
    name.tap()
    name.typeText("Mara Vale")
    let handle = app.textFields["profile-completion-handle"]
    handle.tap()
    handle.typeText("maravale")
    app.swipeDown()
    _ = app.keyboards.firstMatch.waitForNonExistence(timeout: 2)
    return app
  }

  private func submitProfile(_ app: XCUIApplication) -> XCUIElement {
    app.buttons["profile-completion-submit"].tap()
    let error = app.staticTexts["profile-completion-error"]
    XCTAssertTrue(error.waitForExistence(timeout: 3))
    return error
  }

  private func launchLogin(arguments: [String] = []) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-login", "-ui-testing-signed-out", "-ui-testing-allow-exit"] + arguments
    app.launch()
    XCTAssertTrue(app.staticTexts["login-title"].waitForExistence(timeout: 10), app.debugDescription)
    return app
  }

  private func attachScreenshot(named name: String, app: XCUIApplication) {
    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = "iOS \(name)"
    attachment.lifetime = .keepAlways
    add(attachment)
  }
}
