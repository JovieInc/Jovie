import AppKit
import AuthenticationServices
import SwiftUI
import XCTest
@testable import JovieMac

final class MacNativeAuthPortTests: XCTestCase {
  func testDesignFrameRequestBindsItemAndRevisionToTheOperatorWorkspace() throws {
    let id = "6a08f69d-c445-4e8c-b7dd-f7c73ed2c863"
    let revision = String(repeating: "a", count: 32)
    let data = Data("""
      {
        "contract": "jovie.approval/v1", "workspace": "ov", "pendingCount": 1,
        "items": [{
          "contract": "jovie.approval/v1", "id": "\(id)", "workspace": "ov",
          "state": "open", "revision": "\(revision)", "title": "Review the frame?",
          "recommendation": "Review the Pen frame.", "hasProtectedDesignFrame": true,
          "availableDecisions": []
        }]
      }
      """.utf8)
    let observation = try MacApprovalsClient.observation(from: data, workspace: .ovie, sequence: 1)
    let card = try XCTUnwrap(observation.pending.first)
    let path = "/api/mobile/v1/approvals/\(id)/evidence"
    XCTAssertEqual(card.evidencePath, path)
    XCTAssertEqual(card.evidenceRevision, revision)
    XCTAssertTrue(card.availableDecisions.isEmpty)

    let baseURL = try XCTUnwrap(URL(string: "https://staging.jov.ie"))
    let key = MacApprovalEvidenceKey(workspace: .ovie, cardID: id, revision: revision, path: path)
    let url = try MacApprovalsClient.evidenceURL(baseURL: baseURL, key: key)
    XCTAssertEqual(url.absoluteString, "https://staging.jov.ie\(path)?workspace=ov&revision=\(revision)")

    for rejected in [
      MacApprovalEvidenceKey(workspace: .jovie, cardID: id, revision: revision, path: path),
      MacApprovalEvidenceKey(workspace: .ovie, cardID: UUID().uuidString, revision: revision, path: path),
      MacApprovalEvidenceKey(workspace: .ovie, cardID: id, revision: "old", path: path),
      MacApprovalEvidenceKey(workspace: .ovie, cardID: id, revision: revision, path: "https://example.test/frame")
    ] {
      XCTAssertThrowsError(try MacApprovalsClient.evidenceURL(baseURL: baseURL, key: rejected))
    }
  }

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
    appState.route = .signedOut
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

    // A callback from the current browser session still ends the wait.
    let currentCallback = try XCTUnwrap(callbacks.last)
    currentCallback(nil, NSError(
      domain: ASWebAuthenticationSessionErrorDomain,
      code: ASWebAuthenticationSessionError.Code.canceledLogin.rawValue
    ))
    _ = await delivery.next()
    XCTAssertFalse(auth.isOpening)
    XCTAssertFalse(pending.hasCodeVerifier())
    XCTAssertEqual(auth.authErrorMessage, MobileAuthCopy.cancellation)
    XCTAssertEqual(cancellations, 1)
  }

  @MainActor
  func testMacBrowserLaunchFailureClearsThePendingAttempt() async throws {
    var dispatchedURL: URL?
    let (auth, pending) = try makeExternalBrowserHarness { url in
      dispatchedURL = url
      return false
    }
    auth.startBrowserAuth(isMock: false)
    await auth.workTasks.first?.value

    let request = try XCTUnwrap(dispatchedURL)
    XCTAssertEqual(request.host, "staging.jov.ie")
    XCTAssertEqual(request.path, "/auth/start")
    XCTAssertFalse(auth.isOpening)
    XCTAssertFalse(pending.hasCodeVerifier())
    XCTAssertEqual(auth.authErrorMessage, MobileAuthCopy.failure)
  }

  @MainActor
  func testMacBrowserErrorMustMatchTheCurrentAttempt() async throws {
    var launches: [URL] = []
    let (auth, pending) = try makeExternalBrowserHarness { url in
      launches.append(url)
      return true
    }
    auth.startBrowserAuth(isMock: false)
    await auth.workTasks.first?.value
    auth.startBrowserAuth(isMock: false)
    XCTAssertEqual(launches.count, 1)
    XCTAssertTrue(auth.isOpening)

    auth.cancelCurrentAuth()
    XCTAssertFalse(pending.hasCodeVerifier())
    auth.startBrowserAuth(isMock: false)
    await auth.workTasks.first?.value
    XCTAssertEqual(launches.count, 2)
    let first = try browserError(for: XCTUnwrap(launches.first))
    let current = try browserError(for: XCTUnwrap(launches.last))

    auth.handleAuthReturn(first)
    XCTAssertTrue(auth.isOpening)
    XCTAssertTrue(pending.hasCodeVerifier())
    XCTAssertNil(auth.authErrorMessage)

    auth.handleAuthReturn(current)
    XCTAssertFalse(auth.isOpening)
    XCTAssertFalse(pending.hasCodeVerifier())
    XCTAssertNotNil(auth.authErrorMessage)
  }

  @MainActor
  private func makeExternalBrowserHarness(
    open: @escaping @MainActor (URL) -> Bool
  ) throws -> (MobileAuthCoordinator, MobileAuthPendingStore) {
    let defaults = try XCTUnwrap(UserDefaults(suiteName: "MacExternalBrowser-\(UUID())"))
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
    appState.route = .signedOut
    let auth = MobileAuthCoordinator(appState: appState, pendingStore: pending,
      browser: .externalBrowser(open: open), callbackDelay: {}, exchange: { _ in
        XCTFail("A provider error must never exchange a code")
        throw APIClientError.invalidResponse
      })
    return (auth, pending)
  }

  private func browserError(for launch: URL) throws -> URL {
    let items = URLComponents(url: launch, resolvingAgainstBaseURL: false)?.queryItems
    let attempt = try XCTUnwrap(items?.first { $0.name == "native_attempt" }?.value)
    return try XCTUnwrap(URL(string:
      "ie.jov.jovie.mac://auth/complete?error=access_denied&native_attempt=\(attempt)"))
  }

  func testApprovalResponseUsesTheServerCountAndProtectedCardRevision() throws {
    let snapshot = try MacApprovalsClient.observation(from: payload(), workspace: .ovie, sequence: 3)
    XCTAssertEqual(snapshot.workspace, .ovie)
    XCTAssertEqual(snapshot.sequence, 3)
    XCTAssertEqual(snapshot.pending, [
      .init(id: "card-1", question: "Review this artwork?", recommendation: "See the screenshot.",
            evidenceRevision: "rev-1", evidencePath: "/api/admin/hud/visual-qa/run/surface/after", revision: "rev-1")
    ])
  }

  func testDecisionTransportPinsTheOperatorItemRevisionAndWorkspace() throws {
    let id = "38b825bb-9371-4ca8-b9aa-5da61c54f2e3"
    let revision = String(repeating: "a", count: 32)
    let input = MacApprovalDecisionRequest(
      workspace: .ovie, cardID: id, revision: revision, decision: .reject, sequence: 8
    )
    let baseURL = MacNativeEnvironment.staging.configuration.apiBaseURL
    let request = try MacApprovalsClient.decisionRequest(baseURL: baseURL, input)
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.path, "/api/mobile/v1/approvals/\(id)/decision")
    XCTAssertEqual(request.url?.query, "workspace=ov")
    let body = try JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? [String: String]
    XCTAssertEqual(body, ["decision": "reject", "revision": revision, "via": "app"])
    XCTAssertThrowsError(try MacApprovalsClient.decisionRequest(
      baseURL: baseURL, .init(workspace: .jovie, cardID: id, revision: revision, decision: .reject, sequence: 8)
    ))
    XCTAssertThrowsError(try MacApprovalsClient.decisionRequest(
      baseURL: baseURL, .init(workspace: .ovie, cardID: "../other", revision: revision, decision: .reject, sequence: 8)
    ))
  }

  func testDecisionResponseRejectsTheWrongChoiceAndKeepsUnsupportedCardsReadOnly() throws {
    let input = MacApprovalDecisionRequest(
      workspace: .ovie, cardID: "removed", revision: "revision", decision: .approve, sequence: 3
    )
    let envelope = String(decoding: payload(), as: UTF8.self)
    let accepted = Data("{\"decision\":\"approve\",\"observation\":\(envelope)}".utf8)
    let observation = try MacApprovalsClient.decisionObservation(from: accepted, request: input)
    XCTAssertEqual(observation.pending.map(\.id), ["card-1"])
    XCTAssertEqual(observation.sequence, 3)
    XCTAssertEqual(observation.pending.first?.availableDecisions, [])
    let wrongChoice = Data("{\"decision\":\"reject\",\"observation\":\(envelope)}".utf8)
    XCTAssertThrowsError(try MacApprovalsClient.decisionObservation(from: wrongChoice, request: input))
    let stillPending = MacApprovalDecisionRequest(
      workspace: .ovie, cardID: "card-1", revision: "revision", decision: .approve, sequence: 3
    )
    XCTAssertThrowsError(try MacApprovalsClient.decisionObservation(from: accepted, request: stillPending))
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

@MainActor
final class MacApprovalDecisionStateTests: XCTestCase {
  func testDecisionKeepsLoadedCardAndReusesTheServerObservationWithoutAnotherRead() async throws {
    let state = MacApprovalPreviewState(workspace: .ovie)
    let approval = decisionCard()
    let next = MacApprovalPreviewCard(
      id: "next-card", question: "Review next?", recommendation: "Inspect the details.",
      evidenceRevision: nil
    )
    let original = MacApprovalPreviewObservation(workspace: .ovie, sequence: 1, pending: [approval, next])
    XCTAssertTrue(state.receive(original))
    let entered = expectation(description: "Decision transport suspended")
    var complete: CheckedContinuation<MacApprovalPreviewObservation, Never>?
    var requests = 0
    let submitting = try XCTUnwrap(state.decide(.approve, for: approval) { request in
      requests += 1
      XCTAssertEqual(request.cardID, approval.id)
      XCTAssertEqual(request.revision, approval.revision)
      XCTAssertEqual(request.sequence, 2)
      return await withCheckedContinuation { continuation in
        complete = continuation
        entered.fulfill()
      }
    })
    await fulfillment(of: [entered], timeout: 2)
    let refresh = state.refresh { _ in
      XCTFail("The authoritative decision response supplies the next observation")
      return original
    }
    XCTAssertNil(state.decide(.reject, for: approval) { _ in
      XCTFail("The repeated click must not submit")
      return original
    })
    XCTAssertTrue(state.isDeciding)
    XCTAssertFalse(state.canMoveNext)
    state.move(by: 1)
    XCTAssertEqual(state.selected, approval)
    state.select(next.id)
    XCTAssertEqual(state.selected, approval)
    XCTAssertEqual(state.pendingCount, 2)
    XCTAssertEqual(state.status, .current)
    XCTAssertFalse(state.needsForegroundRefresh())

    try XCTUnwrap(complete).resume(returning: .init(workspace: .ovie, sequence: 2, pending: [next]))
    await submitting.value
    await refresh.value
    XCTAssertEqual(requests, 1)
    XCTAssertFalse(state.isDeciding)
    XCTAssertEqual(state.selected, next)
    XCTAssertEqual(state.pendingCount, 1)
    XCTAssertEqual(state.observation?.sequence, 2)
  }

  func testCancelledDecisionCannotPublishAfterTheWorkspaceChanges() async throws {
    let state = MacApprovalPreviewState(workspace: .ovie)
    let card = decisionCard()
    let original = MacApprovalPreviewObservation(workspace: .ovie, sequence: 2, pending: [card])
    XCTAssertTrue(state.receive(original))
    let entered = expectation(description: "Old workspace decision suspended")
    var complete: CheckedContinuation<MacApprovalPreviewObservation, Never>?
    let submitting = try XCTUnwrap(state.decide(.reject, for: card) { _ in
      await withCheckedContinuation { continuation in
        complete = continuation
        entered.fulfill()
      }
    })
    await fulfillment(of: [entered], timeout: 2)
    state.cancelDecision()
    try XCTUnwrap(complete).resume(returning: .init(workspace: .ovie, sequence: 3, pending: []))
    await submitting.value
    XCTAssertEqual(state.observation, original)
    XCTAssertEqual(state.status, .stale)
    XCTAssertFalse(state.isDeciding)
  }

  func testDecisionErrorsRetainTheQueueExceptForAuthoritativeAccessDenial() async throws {
    let state = MacApprovalPreviewState(workspace: .ovie)
    let card = decisionCard()
    let original = MacApprovalPreviewObservation(workspace: .ovie, sequence: 2, pending: [card])
    XCTAssertTrue(state.receive(original))
    let failed = try XCTUnwrap(state.decide(.approve, for: card) { _ in
      throw APIClientError.requestFailed(statusCode: 503)
    })
    await failed.value
    XCTAssertEqual(state.status, .current)
    XCTAssertEqual(state.observation, original)
    XCTAssertNotNil(state.decisionError)

    let invalid = try XCTUnwrap(state.decide(.approve, for: card) { _ in
      .init(workspace: .jovie, sequence: 3, pending: [])
    })
    await invalid.value
    XCTAssertEqual(state.observation, original)
    XCTAssertEqual(state.status, .stale)
    XCTAssertNotNil(state.decisionError)

    XCTAssertTrue(state.receive(original))
    let denied = try XCTUnwrap(state.decide(.approve, for: card) { _ in
      throw MacApprovalAccessDenied()
    })
    await denied.value
    XCTAssertEqual(state.status, .restricted)
    XCTAssertNil(state.selected)
    XCTAssertNil(state.pendingCount)
  }

  func testCreatorStateCannotSubmitEvenIfATestCardClaimsAnAction() {
    let state = MacApprovalPreviewState(workspace: .jovie)
    let card = decisionCard()
    let observation = MacApprovalPreviewObservation(workspace: .jovie, sequence: 1, pending: [card])
    XCTAssertTrue(state.receive(observation))
    XCTAssertNil(state.decide(.approve, for: card) { _ in
      XCTFail("Creator scope must not enter the Operator decision transport")
      return observation
    })
    XCTAssertEqual(state.observation, observation)
  }

  private func decisionCard() -> MacApprovalPreviewCard {
    .init(id: "review-artwork", question: "Keep the crop?", recommendation: "Use the narrower crop.",
          evidenceRevision: nil, revision: String(repeating: "a", count: 32),
          availableDecisions: [.approve, .reject])
  }
}
