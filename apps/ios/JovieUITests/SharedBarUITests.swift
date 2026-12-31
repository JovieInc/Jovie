import XCTest

final class SharedBarUITests: XCTestCase {
  func testApproveUndoSwipeNextAndEmpty() {
    let app = XCUIApplication()
    app.launchArguments = ["-ui-testing-chat", "-ui-testing-approval-queue"]
    app.launch()
    let bar = app.descendants(matching: .any)["shared-bar-approval"].firstMatch
    let undo = app.buttons["Undo"].firstMatch
    func ready() {
      XCTAssertTrue(bar.waitForExistence(timeout: 8))
      let ready = XCTNSPredicateExpectation(
        predicate: NSPredicate(format: "value == %@", "Ready"), object: bar
      )
      XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 3), .completed)
    }
    func drag(_ direction: CGFloat) {
      let start = bar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      start.press(forDuration: 0.1, thenDragTo: start.withOffset(CGVector(dx: direction * 140, dy: 0)))
    }
    ready()
    bar.coordinate(withNormalizedOffset: CGVector(dx: 0.84, dy: 0.5)).tap()
    XCTAssertTrue(undo.waitForExistence(timeout: 2))
    undo.tap()
    ready()
    drag(1)
    XCTAssertTrue(undo.waitForExistence(timeout: 2))
    ready()
    XCTAssertTrue(app.descendants(matching: .any).matching(
      NSPredicate(format: "label CONTAINS %@", "Live video cover")
    ).firstMatch.exists)
    drag(-1)
    XCTAssertTrue(undo.waitForExistence(timeout: 2))
    XCTAssertTrue(app.textFields["chat-composer-input"].waitForExistence(timeout: 8))
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = "iOS shared-bar-empty"
    shot.lifetime = .keepAlways
    add(shot)
  }

  func testSharedBarStates() {
    for size in ["402", "375", "largest"] {
      let app = XCUIApplication()
      app.launchArguments = ["-ui-testing-chat", "-bar-state", "ask", "-bar-size", size]
      app.launch()
      for state in ["ask", "small", "approval", "undo", "listening", "question"] {
        if state != "ask" { app.buttons["next-bar-state"].tap() }
        let bar = app.descendants(matching: .any)["shared-bar-" + state].firstMatch
        XCTAssertTrue(bar.waitForExistence(timeout: 8), state)
        // The state before it has left, and the move between them is over.
        _ = XCTWaiter.wait(for: [XCTestExpectation(description: "Settled")], timeout: 1)
        XCTAssertGreaterThanOrEqual(bar.frame.height, 56)
        if let width = Double(size) {
          XCTAssertEqual(bar.frame.width, CGFloat(width), accuracy: 1)
        }
        XCTAssertLessThan(bar.frame.height, app.frame.height / 2, "The bar took over the screen")
        if ["listening", "question"].contains(state) {
          let send = app.buttons["Send"].firstMatch
          XCTAssertTrue(send.isHittable)
          XCTAssertLessThanOrEqual(send.frame.maxX, bar.frame.maxX)
          XCTAssertLessThanOrEqual(send.frame.maxY, bar.frame.maxY)
        }
        if state == "ask" {
          XCTAssertTrue(app.textFields["chat-composer-input"].exists)
        }
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "iOS shared-bar-" + state + "-" + size
        shot.lifetime = .keepAlways
        add(shot)
      }
      app.terminate()
    }
  }
}
