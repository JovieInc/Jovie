import AppKit
import SwiftUI
import XCTest
@testable import JovieMac

@MainActor
final class MacApprovalEvidenceSlotTests: XCTestCase {
  func testOnlyAnnouncedEvidenceReservesTheImageSlot() async throws {
    let key = MacApprovalEvidenceKey(workspace: .ovie, cardID: "fixture", revision: "visual-revision")
    let evidence = MacApprovalEvidence()
    await evidence.display(nil) { _ in
      XCTFail("A text-only card must not try to read an image")
      return Data()
    }
    let host = NSHostingView(rootView: MacApprovalEvidenceSlot(key: nil, evidence: evidence))
    XCTAssertEqual(host.fittingSize.height, 0)

    host.rootView = MacApprovalEvidenceSlot(key: key, evidence: evidence)
    XCTAssertEqual(evidence.phase(for: key), .loading)
    XCTAssertEqual(host.fittingSize.height, 182)

    await evidence.display(key) { _ in throw CocoaError(.fileReadNoSuchFile) }
    XCTAssertEqual(evidence.phase(for: key), .unavailable)
    XCTAssertEqual(host.fittingSize.height, 182)

    let bitmap = try XCTUnwrap(ImageRenderer(content: Color.gray.frame(width: 1, height: 1)).cgImage)
    let bytes = try XCTUnwrap(NSBitmapImageRep(cgImage: bitmap).representation(using: .png, properties: [:]))
    await evidence.display(key) { _ in bytes }
    XCTAssertEqual(evidence.phase(for: key), .ready)
    XCTAssertEqual(host.fittingSize.height, 182)

    host.rootView = MacApprovalEvidenceSlot(key: nil, evidence: evidence)
    XCTAssertEqual(host.fittingSize.height, 0)
  }
}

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

  @MainActor
  func testBrowserHandoffKeepsTheSignInControlsFootprint() {
    let host = NSHostingView(rootView: MacBrowserSignInControls(
      isWaitingForBrowser: false, error: nil, onContinue: {}, onCancel: {}
    ))
    let idle = host.fittingSize
    XCTAssertGreaterThan(idle.height, 0)

    host.rootView = MacBrowserSignInControls(
      isWaitingForBrowser: true, error: nil, onContinue: {}, onCancel: {}
    )
    XCTAssertEqual(host.fittingSize, idle)

    host.rootView = MacBrowserSignInControls(
      isWaitingForBrowser: false, error: MobileAuthCopy.failure, onContinue: {}, onCancel: {}
    )
    XCTAssertEqual(host.fittingSize, idle)
  }

  @MainActor
  func testCancelledBrowserCannotInterruptTheReplacementAttempt() async throws {
    let suite = "MacBrowserRecovery-\(UUID())"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let pending = MobileAuthPendingStore(defaults: defaults)
    let configuration = MacNativeEnvironment.staging.configuration
    let apiClient = APIClient(
      baseURL: configuration.apiBaseURL, tokenProvider: NativeSessionTokenProvider()
    )
    let appState = AppState(
      configuration: configuration,
      repository: MeRepository(apiClient: apiClient, cache: MeCache(defaults: defaults)),
      brightnessManager: MacScreenBrightnessManager()
    )
    var callbacks: [@Sendable (URL?, Error?) -> Void] = []
    var cancellations = 0
    let (deliveries, delivered) = AsyncStream.makeStream(of: Void.self)
    var delivery = deliveries.makeAsyncIterator()
    let browser = MobileAuthBrowserDependencies(dispatch: { operation in
      Task { @MainActor in
        operation()
        delivered.yield(())
      }
    }, makeNativeAttempt: {
      String(repeating: "A", count: 42) + String(callbacks.count)
    }, makeVerifier: { "fixture-verifier" },
      waitForPresentation: {}, hasPresentationAnchor: { true },
      makeSession: { _, _, callback in
        callbacks.append(callback)
        return MobileAuthBrowserSession(start: { true }, cancel: { cancellations += 1 })
      })
    let auth = MobileAuthCoordinator(appState: appState, pendingStore: pending, browser: browser,
      callbackDelay: {}, exchange: { _ in
        XCTFail("A cancelled attempt must never exchange a code")
        throw APIClientError.invalidResponse
      })
    auth.startBrowserAuth(isMock: false)
    await auth.workTasks.first?.value
    XCTAssertTrue(auth.isOpening)
    let staleCallback = try XCTUnwrap(callbacks.first)

    auth.cancelCurrentAuth()
    XCTAssertFalse(auth.isOpening)
    XCTAssertEqual(cancellations, 1)
    auth.startBrowserAuth(isMock: false)
    await auth.workTasks.first?.value
    XCTAssertEqual(callbacks.count, 2)
    let replacement = pending.snapshot()

    let displaced = URL(string: "ie.jov.jovie.mac://auth/complete?code=old&state=old&native_attempt="
      + String(repeating: "A", count: 42) + "0")!
    staleCallback(displaced, nil)
    _ = await delivery.next()
    XCTAssertTrue(auth.isOpening)
    XCTAssertTrue(pending.isCurrent(replacement))
    XCTAssertNil(auth.authErrorMessage)
    auth.cancelCurrentAuth()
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
