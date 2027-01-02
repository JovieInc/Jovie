import XCTest

/// Offline, didn't load, turned off and paying: every state is made up by the
/// launch arguments. Nothing here opens billing or uses the network.
final class StateVisualUITests: XCTestCase {
  override func setUpWithError() throws {
    continueAfterFailure = false
  }

  func testOffline() {
    let inbox = show("offline-inbox", ["-ui-testing-inbox-offline"], "You’re offline")
    XCTAssertTrue(says(inbox, "This is from "))
    XCTAssertFalse(inbox.buttons["inbox-ask-jovie"].exists)
    XCTAssertTrue(says(show("offline-calendar", ["-ui-testing-calendar-offline"], "You’re offline"), "This is from "))
    XCTAssertTrue(says(
      show("offline-audience", ["-ui-testing-audience", "-offline"], "You’re offline"), "These numbers are from "))
    let chat = show("offline-chat", ["-ui-testing-chat", "-short-chat", "-offline"], "You’re offline")
    XCTAssertTrue(says(chat, "You can still read your chats"))
    XCTAssertFalse(chat.textFields["chat-composer-input"].exists)
  }

  func testDidNotLoad() {
    let inbox = show("failed-inbox", ["-ui-testing-inbox", "-failed-inbox"], "Inbox didn’t load")
    XCTAssertTrue(inbox.buttons["inbox-retry"].isHittable)
    let audience = show("failed-audience", ["-ui-testing-audience", "-failed-audience"], "Audience didn’t load")
    XCTAssertTrue(audience.buttons["audience-retry"].isHittable)
    let page = launch(["-ui-testing-ready", "-ui-testing-public-profile-error"])
    let open = page.buttons["Open Public Profile"]
    XCTAssertTrue(open.waitForExistence(timeout: 8))
    open.tap()
    XCTAssertTrue(page.buttons["public-profile-retry"].waitForExistence(timeout: 8))
    settle()
    let words = page.staticTexts["Your page didn’t load"].firstMatch.frame
    XCTAssertEqual(words.minY / page.frame.height, 0.6, accuracy: 0.03, "The words left their place")
    capture("failed-page", page)
  }

  func testLock() {
    let failed = show("lock-failed", ["-ui-testing-chat", "-lock-failed"], "That didn’t work")
    XCTAssertEqual(failed.buttons["biometric-unlock"].label, "Try again")
    XCTAssertTrue(failed.buttons["biometric-logout"].isHittable)
    _ = show("lock-no-passcode", ["-ui-testing-chat", "-lock-no-passcode"], "Set a passcode first")
    let cover = launch(["-ui-testing-chat", "-app-cover"])
    XCTAssertTrue(cover.descendants(matching: .any)["biometric-privacy-shield"].firstMatch.waitForExistence(timeout: 8))
    capture("app-cover", cover)
  }

  func testTalkStops() {
    let nothing = show("talk-nothing", ["-ui-testing-chat", "-talk-nothing"], "Nothing came through")
    XCTAssertTrue(nothing.buttons["Try again"].isHittable)
    let cut = show("talk-cut-off", ["-ui-testing-chat", "-talk-cut-off"], "That got cut off")
    XCTAssertTrue(cut.buttons["Send"].isHittable && cut.buttons["Start over"].isHittable)
    let offline = show("talk-offline", ["-ui-testing-chat", "-talk-offline"], "Jovie can’t hear you yet")
    XCTAssertFalse(offline.buttons["Try again"].exists)
    offline.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(offline.staticTexts["Jovie can’t hear you yet"].waitForNonExistence(timeout: 5))
    let speech = show("speech-off", ["-ui-testing-chat", "-speech-off"], "Jovie can’t write this down")
    XCTAssertTrue(speech.buttons["open-settings"].isHittable)
  }

  func testCameraStops() {
    let off = show("camera-off", ["-ui-testing-chat", "-camera-off"], "Jovie can’t see you")
    XCTAssertTrue(off.buttons["open-settings"].isHittable)
    XCTAssertTrue(off.buttons["capture-stop-close"].isHittable)
    let take = show("take-not-saved", ["-ui-testing-chat", "-take-not-saved"], "That take didn’t save")
    XCTAssertTrue(take.buttons["Try again"].isHittable)
  }

  func testApprovalDidNotSend() {
    let app = launch(["-ui-testing-chat", "-ui-testing-approval-queue", "-approval-fails"])
    let bar = app.descendants(matching: .any)["shared-bar-approval"].firstMatch
    XCTAssertTrue(bar.waitForExistence(timeout: 8))
    let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "Ready"), object: bar)
    XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 5), .completed)
    bar.coordinate(withNormalizedOffset: CGVector(dx: 0.84, dy: 0.5)).tap()
    let retry = app.buttons["Try again"].firstMatch
    XCTAssertTrue(retry.waitForExistence(timeout: 12), app.debugDescription)
    XCTAssertTrue(says(app, "Playlist pitch didn’t send"))
    settle()
    capture("approval-not-sent", app)
    // The words lead back to the approval itself.
    app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "didn’t send")).firstMatch.tap()
    XCTAssertTrue(bar.waitForExistence(timeout: 5))
  }

  func testPayingInChat() {
    let out = show("plan-out", ["-ui-testing-chat", "-plan", "out"], "That’s your 15 this week")
    XCTAssertTrue(says(out, "Pro gives you 70, $20 a month"))
    XCTAssertTrue(out.buttons["Get Pro"].isHittable)
    let abroad = show(
      "plan-out-outside-us", ["-ui-testing-chat", "-plan", "out", "-outside-us"], "That’s your 15 this week")
    XCTAssertFalse(abroad.buttons["Get Pro"].exists)
    XCTAssertFalse(says(abroad, "$"))
    _ = show("plan-wait", ["-ui-testing-chat", "-plan", "wait"], "That’s your 70 this week")
    let few = show("plan-few", ["-ui-testing-chat", "-plan", "few"], "3 messages left this week")
    XCTAssertTrue(few.textFields["chat-composer-input"].isHittable)
    let unchecked = show("plan-unchecked", ["-ui-testing-chat", "-plan", "unchecked"], "Couldn’t check your plan")
    XCTAssertTrue(unchecked.buttons["Try again"].isHittable)
    let card = launch(["-ui-testing-chat", "-plan", "card"])
    XCTAssertTrue(card.buttons["Update"].firstMatch.waitForExistence(timeout: 8))
    settle()
    capture("plan-card-failed", card)
    let web = show("finish-on-web", ["-ui-testing-chat", "-finish-on-web"], "Finish on the web")
    XCTAssertTrue(web.buttons["chat-finish-on-web"].isHittable)
  }

  func testPlan() {
    let free = openPlan("free")
    XCTAssertTrue(free.buttons["plan-get-pro"].waitForExistence(timeout: 8))
    XCTAssertTrue(says(free, "15 messages a week, 4 left"))
    settle()
    capture("plan-free", free)
    let pro = openPlan("pro")
    XCTAssertTrue(pro.buttons["plan-manage"].waitForExistence(timeout: 8))
    XCTAssertTrue(says(pro, "Renews January 12"))
    settle()
    capture("plan-pro", pro)
    let abroad = openPlan("free", ["-outside-us"])
    XCTAssertTrue(says(abroad, "15 messages a week, 4 left"))
    XCTAssertFalse(abroad.buttons["plan-get-pro"].exists)
    XCTAssertFalse(says(abroad, "$", wait: 0))
  }

  func testLargestText() {
    let size = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
    let out = show("plan-out-large-text", ["-ui-testing-chat", "-plan", "out"] + size, "That’s your 15 this week")
    XCTAssertTrue(out.buttons["Get Pro"].isHittable)
    let cut = show("talk-cut-off-large-text", ["-ui-testing-chat", "-talk-cut-off"] + size, "That got cut off")
    XCTAssertTrue(cut.buttons["Send"].isHittable)
    let plan = openPlan("free", size)
    XCTAssertTrue(plan.buttons["plan-get-pro"].waitForExistence(timeout: 8))
    settle()
    capture("plan-free-large-text", plan)
  }

  private func openPlan(_ kind: String, _ extra: [String] = []) -> XCUIApplication {
    let app = launch(["-ui-testing-settings", "-plan", kind] + extra)
    let row = app.descendants(matching: .any)["settings-plan"].firstMatch
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 8), app.debugDescription)
    // The list only makes a row once it's near the screen, and large text pushes this one far down.
    for _ in 0..<6 where !(row.exists && row.isHittable) { app.swipeUp() }
    XCTAssertTrue(row.exists, app.debugDescription)
    row.tap()
    XCTAssertTrue(app.navigationBars["Plan"].waitForExistence(timeout: 8), app.debugDescription)
    return app
  }

  private func show(_ name: String, _ arguments: [String], _ words: String) -> XCUIApplication {
    let app = launch(arguments)
    XCTAssertTrue(says(app, words, wait: 10), "\(name)\n\(app.debugDescription)")
    settle()
    capture(name, app)
    return app
  }

  private func says(_ app: XCUIApplication, _ words: String, wait: TimeInterval = 3) -> Bool {
    let match = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    return wait > 0 ? match.waitForExistence(timeout: wait) : match.exists
  }

  /// The launch screen fades and the numbers count up for about a second.
  private func settle() {
    _ = XCTWaiter.wait(for: [XCTestExpectation(description: "Settled")], timeout: 1.5)
  }

  private func launch(_ arguments: [String]) -> XCUIApplication {
    let app = XCUIApplication()
    app.terminate()
    app.launchArguments = arguments
    if let index = arguments.firstIndex(of: "-plan") {
      app.launchEnvironment["JOVIE_UI_TEST_PLAN"] = planAnswer(arguments[index + 1])
    }
    app.launch()
    return app
  }

  /// What the web would answer for each kind of plan. No one here can pay.
  private func planAnswer(_ kind: String) -> String {
    let pro = kind == "pro" || kind == "wait"
    let left = ["few": 3, "free": 4, "pro": 52][kind] ?? 0
    func next(_ parts: DateComponents) -> String {
      let date = Calendar.current.nextDate(after: .now, matching: parts, matchingPolicy: .nextTime) ?? .now
      return date.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    }
    var answer: [String: Any] = [
      "contract": "jovie.plan/v1", "verified": kind != "unchecked", "paid": pro,
      "name": pro ? "Jovie Pro" : "Free", "cardFailed": kind == "card"
    ]
    if kind != "unchecked" {
      answer["messages"] = [
        "limit": pro ? 70 : 15, "remaining": left, "nearLimit": kind == "few",
        "resetAt": next(DateComponents(hour: 9, weekday: 3))
      ] as [String: Any]
    }
    if pro {
      answer["nextDate"] = ["word": "Renews", "at": next(DateComponents(month: 1, day: 12, hour: 12))]
    } else {
      let adds = [
        ("Messages to Jovie", "70 a week"), ("Saved contacts", "No limit"), ("Playlist pitches", "5 a release"),
        ("Merch from your covers", "Included"), ("Verified badge", "Included")
      ].map { ["label": $0.0, "value": $0.1] }
      answer["offer"] = [
        "name": "Jovie Pro", "amountCents": 2000, "currency": "usd", "cadence": "a month",
        "messages": 70, "adds": adds
      ] as [String: Any]
    }
    guard let data = try? JSONSerialization.data(withJSONObject: answer) else { return "" }
    return String(decoding: data, as: UTF8.self)
  }

  private func capture(_ name: String, _ app: XCUIApplication) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = "iOS pr-visual-" + name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
