import XCTest

extension JovieUITests {
  @objc
  func testEveryRootOpensBothPanesFromMidScreen() {
    let app = launchMockApp(launchArgument: "-ui-testing-chat", expectedElementDescription: "chat composer") {
      $0.textFields["chat-composer-input"]
    }
    let drawer = app.buttons["shell-drawer-surface-shell-tab-chat"]
    let rail = app.buttons["shell-rail-talk"]
    let main = app.buttons["shell-drawer-open"]
    let roots = [
      ("home", "chat"),
      ("work", "library"),
      ("identity", "profile"),
      ("audience", "audience"),
      ("inbox", "inbox"),
      ("calendar", "calendar"),
    ]

    XCTAssertTrue(waitForHittable(main, timeout: 3))
    XCTAssertFalse(drawer.isHittable)
    XCTAssertFalse(rail.isHittable)

    for (name, tab) in roots {
      if tab != "chat" {
        main.tap()
        let destination = app.buttons["shell-drawer-surface-shell-tab-\(tab)"]
        guard waitForHittable(destination, timeout: 3) else {
          XCTFail("Missing sidebar destination for \(name)")
          return
        }
        destination.tap()
      }
      XCTAssertTrue(waitForHittable(main, timeout: 3))
      attachScreenshot(named: "shell-\(name)-main", app: app)

      // Inbox cards own their horizontal pans, so start between the toolbar controls.
      let toolbarFrame = main.frame
      let y = tab == "inbox" ? (toolbarFrame.midY - app.frame.minY) / app.frame.height : 0.55

      func point(_ x: CGFloat) -> XCUICoordinate {
        app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
      }

      point(0.35).press(forDuration: 0.05, thenDragTo: point(0.9))
      XCTAssertTrue(waitForHittable(drawer, timeout: 3), "\(name) sidebar")
      attachScreenshot(named: "shell-\(name)-sidebar", app: app)
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
      XCTAssertTrue(waitForHittable(main, timeout: 3))

      point(0.65).press(forDuration: 0.05, thenDragTo: point(0.1))
      XCTAssertTrue(waitForHittable(rail, timeout: 3), "\(name) right rail")
      attachScreenshot(named: "shell-\(name)-rail", app: app)
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.03, dy: 0.5)).tap()
      XCTAssertTrue(waitForHittable(main, timeout: 3))
      XCTAssertEqual(main.frame, toolbarFrame, "\(name) toolbar should return to the same frame")
    }
  }
}
