import XCTest
@testable import JovieMac

final class MacNativeAuthPortTests: XCTestCase {
  func testMacBuildUsesItsOwnBrowserClientAndCallback() throws {
    let attempt = String(repeating: "a", count: 43)
    let start = try XCTUnwrap(MobileBrowserAuthURLBuilder.signInURL(
      baseURL: URL(string: "https://staging.jov.ie")!, returnRoute: "/app/ov",
      codeChallenge: "test-challenge", nativeAttempt: attempt
    ))
    let query = try XCTUnwrap(URLComponents(url: start, resolvingAgainstBaseURL: false)?.queryItems)
    XCTAssertEqual(query.first { $0.name == "client" }?.value, "macos")
    XCTAssertEqual(query.first { $0.name == "native_attempt" }?.value, attempt)
    XCTAssertEqual(query.first { $0.name == "code_challenge_method" }?.value, "S256")
    XCTAssertTrue(MobileAuthReturnParser.isCodeCallback(
      URL(string: "ie.jov.jovie.mac://auth/complete?code=code&state=state")!
    ))
    XCTAssertTrue(MobileAuthReturnParser.isCodeCallback(
      URL(string: "https://staging.jov.ie/auth/macos/complete?code=code&state=state")!
    ))
    XCTAssertFalse(MobileAuthReturnParser.isCodeCallback(
      URL(string: "ie.jov.jovie://auth/complete?code=code&state=state")!
    ))
    XCTAssertFalse(MobileAuthReturnParser.isCodeCallback(
      URL(string: "https://staging.jov.ie/auth/ios/complete?code=code&state=state")!
    ))
  }
  func testStagingAndProductionUseSeparateCredentialServicesAndTrustedHosts() {
    let staging = MacNativeEnvironment.staging
    let production = MacNativeEnvironment.production
    XCTAssertEqual(staging.configuration.apiBaseURL.host, "staging.jov.ie")
    XCTAssertEqual(staging.configuration.webBaseURL, staging.configuration.apiBaseURL)
    XCTAssertEqual(production.configuration.apiBaseURL.host, "jov.ie")
    XCTAssertNotEqual(staging.storagePrefix, production.storagePrefix)
    XCTAssertNil(MacNativeEnvironment(rawValue: "https://untrusted.example"))
  }

  func testApprovalResponseUsesTheServerCountAndProtectedCardRevision() throws {
    let snapshot = try MacApprovalsClient.observation(from: payload(), workspace: .ovie, sequence: 3)
    XCTAssertEqual(snapshot.workspace, .ovie)
    XCTAssertEqual(snapshot.sequence, 3)
    XCTAssertEqual(snapshot.pending, [
      .init(id: "card-1", question: "Review this artwork?", recommendation: "See the screenshot.",
            evidenceRevision: "rev-1", evidencePath: "/api/admin/hud/visual-qa/run/surface/after")
    ])
  }

  func testApprovalResponseRejectsWrongWorkspaceCountsAndClosedItems() {
    XCTAssertThrowsError(try MacApprovalsClient.observation(from: payload(), workspace: .jovie, sequence: 4))
    XCTAssertThrowsError(try MacApprovalsClient.observation(from: payload(count: 2), workspace: .ovie, sequence: 4))
    XCTAssertThrowsError(try MacApprovalsClient.observation(from: payload(state: "decided"), workspace: .ovie, sequence: 4))
    XCTAssertThrowsError(try MacApprovalsClient.observation(from: payload(itemWorkspace: "customer"), workspace: .ovie, sequence: 4))
  }

  func testUntrustedEvidenceNeverBecomesAnAuthenticatedRead() throws {
    for path in [
      "https://jov.ie/api/admin/hud/visual-qa/run/surface/after",
      "//other.example/api/admin/hud/visual-qa/run/surface/after",
      "/api/admin/hud/visual-qa/run/%2E%2E/after",
      "/api/admin/hud/visual-qa/run/surface/after?credential=forbidden",
      "/api/admin/hud/visual-qa/run/surface/overlay"
    ] {
      XCTAssertNil(MacApprovalsClient.protectedEvidencePath(path))
    }
    let received = try MacApprovalsClient.observation(
      from: payload(screenshot: "https://untrusted.example/art.png"), workspace: .ovie, sequence: 1
    )
    XCTAssertEqual(received.pending.count, 1)
    XCTAssertNil(received.pending.first?.evidencePath)
  }

  @MainActor
  func testRapidForegroundKeepsARecentlyLoadedQueueWithoutAnotherRead() {
    let now = ContinuousClock.now
    let state = MacApprovalPreviewState(workspace: .ovie)
    XCTAssertTrue(state.needsForegroundRefresh(now: now))
    XCTAssertTrue(state.receive(.init(workspace: .ovie, sequence: 1, pending: [])))
    XCTAssertFalse(state.needsForegroundRefresh(now: now.advanced(by: .seconds(20))))
    XCTAssertTrue(state.needsForegroundRefresh(now: now.advanced(by: .seconds(31))))
    state.failRefresh()
    XCTAssertTrue(state.needsForegroundRefresh(now: now))
    XCTAssertEqual(state.pendingCount, 0)
  }

  @MainActor
  func testDeniedApprovalReadRemovesThePreviousCountAndSelection() async throws {
    let state = MacApprovalPreviewState(workspace: .ovie)
    let snapshot = try MacApprovalsClient.observation(from: payload(), workspace: .ovie, sequence: 1)
    XCTAssertTrue(state.receive(snapshot))
    XCTAssertEqual(state.selectedID, "card-1")
    XCTAssertEqual(state.pendingCount, 1)

    await state.refresh { _ in throw APIClientError.requestFailed(statusCode: 503) }.value
    XCTAssertEqual(state.status, .stale)
    XCTAssertEqual(state.selectedID, "card-1")
    XCTAssertEqual(state.pendingCount, 1)

    await state.refresh { _ in throw MacApprovalAccessDenied() }.value
    XCTAssertEqual(state.status, .restricted)
    XCTAssertNil(state.pendingCount)
    XCTAssertNil(state.selectedID)
    XCTAssertTrue(state.cards.isEmpty)
    XCTAssertFalse(state.needsForegroundRefresh())

    let recovered = try MacApprovalsClient.observation(from: payload(), workspace: .ovie, sequence: 2)
    await state.refresh { _ in recovered }.value
    XCTAssertEqual(state.status, .current)
    XCTAssertEqual(state.pendingCount, 1)
  }

  private func payload(
    count: Int = 1, state: String = "open", itemWorkspace: String = "ov",
    screenshot: String = "/api/admin/hud/visual-qa/run/surface/after"
  ) -> Data {
    Data("""
    {"contract":"jovie.approval/v1","workspace":"ov","pendingCount":\(count),"items":[{
      "contract":"jovie.approval/v1","id":"card-1","workspace":"\(itemWorkspace)","state":"\(state)","revision":"rev-1",
      "title":"Review this artwork?","recommendation":"See the screenshot.","protectedScreenshotPath":"\(screenshot)"
    }]}
    """.utf8)
  }

}
