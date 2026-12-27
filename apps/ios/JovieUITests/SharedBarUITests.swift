import XCTest

final class SharedBarUITests: XCTestCase {
  func testSharedBarStates() {
    for state in ["ask", "small", "approval", "undo", "listening", "question"] {
      for size in ["402", "375", "largest"] {
        let app = XCUIApplication()
        app.launchArguments = [
          "-ui-testing-chat", "-ui-testing-allow-exit", "-bar-state", state, "-bar-size", size
        ]
        app.launch()
        let bar = app.descendants(matching: .any)["shared-bar-" + state].firstMatch
        XCTAssertTrue(bar.waitForExistence(timeout: 8))
        XCTAssertGreaterThanOrEqual(bar.frame.height, 56)
        if let width = Double(size) {
          XCTAssertEqual(bar.frame.width, CGFloat(width), accuracy: 1)
        }
        if state == "ask" {
          XCTAssertTrue(app.textFields["chat-composer-input"].exists)
        }
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "iOS shared-bar-" + state + "-" + size
        shot.lifetime = .keepAlways
        add(shot)
        app.terminate()
      }
    }
  }
}
