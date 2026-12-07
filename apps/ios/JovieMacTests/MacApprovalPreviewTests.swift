import AppKit
import SwiftUI
import XCTest
@testable import JovieMac

final class MacApprovalPreviewBoundaryTests: XCTestCase {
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

  func testApprovalPreviewUsesOnlyTheExactDebugArgument() {
    let flag = "--jovie-development-approvals"
    XCTAssertEqual(MacDevelopmentContent.resolve(arguments: ["JovieMac", flag + "=true"]), .unavailable)
    #if DEBUG
    XCTAssertEqual(MacDevelopmentContent.resolve(arguments: ["JovieMac", flag]), .approvalPreview)
    #else
    XCTAssertEqual(MacDevelopmentContent.resolve(arguments: ["JovieMac", flag]), .unavailable)
    #endif
  }
}

@MainActor
final class MacApprovalPresentationReadTests: XCTestCase {
  func testScopedReadsKeepThePreviousApprovalUntilAnAcceptedReplacement() async {
    let state = MacApprovalPreviewState(workspace: .ovie)
    let approval = MacApprovalPreviewCard(
      id: "approved-artwork",
      question: "Use this artwork?",
      recommendation: "Review the preview.",
      evidenceRevision: "artwork-v2"
    )
    let previous = MacApprovalPreviewObservation(workspace: .ovie, sequence: 1, pending: [approval])
    let started = expectation(description: "Mounting Home requests the active workspace")
    let view = MacApprovalPreview(
      state: state,
      readApprovals: { workspace in
        XCTAssertEqual(workspace, .ovie)
        started.fulfill()
        return previous
      },
      readEvidence: { _ in throw CocoaError(.fileReadNoSuchFile) }
    )
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1200, height: 760),
      styleMask: [.borderless], backing: .buffered, defer: false
    )
    window.isReleasedWhenClosed = false
    defer { window.close() }
    let host = NSHostingView(rootView: view)
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    host.displayIfNeeded()
    await fulfillment(of: [started], timeout: 2)
    XCTAssertFalse(window.isVisible)
    XCTAssertEqual(state.selected, approval)
    XCTAssertEqual(state.pendingCount, 1)

    await state.refresh { _ in
      .init(workspace: .jovie, sequence: 2, pending: [])
    }.value
    XCTAssertEqual(state.status, .stale)
    XCTAssertEqual(state.observation, previous)
    XCTAssertEqual(state.selected, approval)

    await state.refresh { workspace in
      .init(workspace: workspace, sequence: 2, pending: [])
    }.value
    XCTAssertEqual(state.status, .current)
    XCTAssertEqual(state.pendingCount, 0)
    XCTAssertNil(state.selected)
  }
  func testMountedHomeKeepsItsComposerAndCountDuringADecision() async throws {
    let state = MacApprovalPreviewState(workspace: .ovie)
    let card = MacApprovalPreviewCard(
      id: "fixture", question: "Keep the crop?", recommendation: "Use the narrower crop.",
      evidenceRevision: nil, revision: String(repeating: "a", count: 32),
      availableDecisions: [.approve, .reject]
    )
    let original = MacApprovalPreviewObservation(workspace: .ovie, sequence: 1, pending: [card])
    XCTAssertTrue(state.receive(original))
    let started = expectation(description: "Fake decision waits for its response")
    var completion: CheckedContinuation<MacApprovalPreviewObservation, Never>?
    let submit: MacApprovalSubmitDecision = { _ in
      await withCheckedContinuation { continuation in
        completion = continuation
        started.fulfill()
      }
    }
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1200, height: 760),
      styleMask: [.borderless], backing: .buffered, defer: false
    )
    window.isReleasedWhenClosed = false
    defer { window.close() }
    let host = NSHostingView(rootView: MacApprovalPreview(
      state: state, readApprovals: { _ in original },
      readEvidence: { _ in throw CocoaError(.fileReadNoSuchFile) },
      submitDecision: submit
    ))
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    let editor = try XCTUnwrap(findEditor(in: host))
    let initialFrame = editor.convert(editor.bounds, to: host)
    editor.insertText("Keep this draft", replacementRange: NSRange(location: NSNotFound, length: 0))
    let pending = try XCTUnwrap(state.decide(.approve, for: card, using: submit))
    await fulfillment(of: [started], timeout: 2)
    host.layoutSubtreeIfNeeded()
    XCTAssertTrue(findEditor(in: host) === editor)
    XCTAssertEqual(editor.convert(editor.bounds, to: host), initialFrame)
    XCTAssertEqual(editor.string, "Keep this draft")
    XCTAssertEqual(state.pendingCount, 1)
    XCTAssertEqual(state.selected, card)

    try XCTUnwrap(completion).resume(returning: .init(workspace: .ovie, sequence: 2, pending: []))
    await pending.value
    host.layoutSubtreeIfNeeded()
    XCTAssertTrue(findEditor(in: host) === editor)
    XCTAssertEqual(editor.convert(editor.bounds, to: host), initialFrame)
    XCTAssertEqual(state.pendingCount, 0)
    XCTAssertFalse(window.isVisible)
  }

  func testNewOwnerInSameWorkspaceReplacesTheDraftAndEvidenceReader() async throws {
    let card = MacApprovalPreviewCard(
      id: "same-case", question: "Review this?", recommendation: "Check the screenshot.",
      evidenceRevision: "same-revision"
    )
    let observation = MacApprovalPreviewObservation(workspace: .ovie, sequence: 1, pending: [card])
    let outgoing = MacApprovalPreviewState(workspace: .ovie)
    let incoming = MacApprovalPreviewState(workspace: .ovie)
    outgoing.receive(observation)
    incoming.receive(observation)

    let oldRead = expectation(description: "Original session requests the image")
    let newRead = expectation(description: "Replacement session requests its own image")
    let expectedKey = MacApprovalEvidenceKey(workspace: .ovie, cardID: card.id, revision: "same-revision")
    func preview(_ state: MacApprovalPreviewState, read: XCTestExpectation) -> MacApprovalPreview {
      MacApprovalPreview(
        state: state,
        readApprovals: { _ in observation },
        readEvidence: { key in
          XCTAssertEqual(key, expectedKey)
          read.fulfill()
          throw CocoaError(.fileReadNoSuchFile)
        }
      )
    }

    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1200, height: 760),
      styleMask: [.borderless], backing: .buffered, defer: false
    )
    window.isReleasedWhenClosed = false
    defer { window.close() }
    let host = NSHostingView(rootView: preview(outgoing, read: oldRead))
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    host.displayIfNeeded()
    await fulfillment(of: [oldRead], timeout: 2)

    let oldEditor = try XCTUnwrap(findEditor(in: host))
    oldEditor.insertText("First session draft", replacementRange: NSRange(location: NSNotFound, length: 0))
    XCTAssertEqual(oldEditor.string, "First session draft")

    host.rootView = preview(incoming, read: newRead)
    host.layoutSubtreeIfNeeded()
    host.displayIfNeeded()
    await fulfillment(of: [newRead], timeout: 2)
    let newEditor = try XCTUnwrap(findEditor(in: host))
    XCTAssertFalse(window.isVisible)
    XCTAssertFalse(oldEditor === newEditor)
    XCTAssertTrue(newEditor.string.isEmpty)
  }

}

#if DEBUG

@MainActor
final class MacApprovalPreviewTests: XCTestCase {
  func testRefreshKeepsTheQueueAndSelectionAcrossReordering() throws {
    let state = MacApprovalPreviewFixture.seeded(.ovie)
    state.move(by: 1)
    let original = try XCTUnwrap(state.observation)
    let selected = try XCTUnwrap(state.selected)
    state.beginRefresh()
    XCTAssertEqual(state.status, .refreshing)
    XCTAssertEqual(state.pendingCount, 7)
    XCTAssertEqual(state.selected, selected)
    state.failRefresh()
    XCTAssertEqual(state.status, .stale)
    XCTAssertEqual(state.cards, original.pending)
    state.receive(.init(workspace: .ovie, sequence: 2, pending: Array(original.pending.reversed())))
    XCTAssertEqual(state.status, .current)
    XCTAssertEqual(state.pendingCount, 7)
    XCTAssertEqual(state.selected, selected)
    XCTAssertEqual(state.selectedIndex, 5)
  }

  func testResolvedItemDisappearsAndReplayCannotRestoreIt() throws {
    let state = MacApprovalPreviewFixture.seeded(.ovie)
    state.move(by: 1)
    let original = try XCTUnwrap(state.observation)
    let resolved = try XCTUnwrap(state.selected)
    let remaining = original.pending.filter { $0.id != resolved.id }
    let refreshed = MacApprovalPreviewObservation(workspace: .ovie, sequence: 2, pending: remaining)
    state.receive(refreshed)
    state.receive(refreshed)
    state.receive(original)
    XCTAssertEqual(state.pendingCount, 6)
    XCTAssertEqual(state.cards, remaining)
    XCTAssertEqual(state.selected, original.pending[2])
  }

  func testDifferentWorkspaceAndConflictingReplayCannotReplaceTheObservation() throws {
    let state = MacApprovalPreviewFixture.seeded(.jovie)
    let saved = try XCTUnwrap(state.observation)
    state.receive(MacApprovalPreviewFixture.observation(.ovie, sequence: 100))
    state.receive(.init(workspace: .jovie, sequence: saved.sequence, pending: []))
    state.receive(.init(workspace: .jovie, sequence: 101, pending: saved.pending + saved.pending))
    XCTAssertEqual(state.observation, saved)
    XCTAssertEqual(state.pendingCount, 1)
    XCTAssertEqual(state.selectedID, "creator-profile")
  }

  func testEmptyUnavailableAndLoadingHaveDifferentMeanings() {
    let state = MacApprovalPreviewState(workspace: .ovie)
    XCTAssertEqual(state.status, .loading)
    XCTAssertNil(state.pendingCount)
    state.failRefresh()
    XCTAssertEqual(state.status, .unavailable)
    XCTAssertNil(state.pendingCount)
    state.receive(.init(workspace: .ovie, sequence: 1, pending: []))
    XCTAssertEqual(state.status, .current)
    XCTAssertEqual(state.pendingCount, 0)
    XCTAssertNil(state.selected)
  }

  func testNavigationAtEitherEndChangesSelectionOnly() {
    let state = MacApprovalPreviewFixture.seeded(.ovie)
    let observation = state.observation
    state.move(by: -1)
    XCTAssertEqual(state.selectedIndex, 0)
    for _ in 0..<8 { state.move(by: 1) }
    XCTAssertEqual(state.selectedIndex, 6)
    let lastID = state.selectedID
    state.select("missing")
    XCTAssertEqual(state.selectedID, lastID)
    XCTAssertEqual(state.observation, observation)
  }

  func testImageBytesDecodeOnceAndInvalidBytesShowTheFallback() async throws {
    let evidence = MacApprovalEvidence()
    let key = MacApprovalEvidenceKey(workspace: .ovie, cardID: "sample", revision: "first")
    let next = MacApprovalEvidenceKey(workspace: .ovie, cardID: "sample", revision: "second")
    let valid = try MacApprovalEvidenceFixture.png()
    var reads = 0
    await evidence.display(key) { _ in
      reads += 1
      return valid
    }
    let raster = try XCTUnwrap(evidence.image(for: key))
    XCTAssertEqual(raster.width, 880)
    XCTAssertEqual(raster.height, 364)
    await evidence.display(key) { _ in
      reads += 1
      return valid
    }
    XCTAssertEqual(reads, 1)
    XCTAssertEqual(evidence.phase(for: key), .ready)

    await evidence.display(next) { _ in Data("corrupt bytes".utf8) }
    XCTAssertNil(evidence.image(for: key))
    XCTAssertNil(evidence.image(for: next))
    XCTAssertEqual(evidence.phase(for: next), .unavailable)
  }

  func testRasterDecoderKeepsLargeScreenshotsAtCardResolution() throws {
    let renderer = ImageRenderer(content: Color.gray.frame(width: 2000, height: 1000))
    renderer.scale = 1
    let image = try XCTUnwrap(renderer.cgImage)
    let bytes = try XCTUnwrap(NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]))
    let thumbnail = try XCTUnwrap(MacApprovalRaster.decode(bytes))
    XCTAssertEqual(thumbnail.width, 1280)
    XCTAssertEqual(thumbnail.height, 640)
  }

  func testLateOperatorImageCannotAppearInCreatorWorkspace() async throws {
    let evidence = MacApprovalEvidence()
    let operatorKey = MacApprovalEvidenceKey(workspace: .ovie, cardID: "same", revision: "same")
    let creatorKey = MacApprovalEvidenceKey(workspace: .jovie, cardID: "same", revision: "same")
    let bytes = try MacApprovalEvidenceFixture.png()
    var finishRead: CheckedContinuation<Data, Never>?
    let entered = expectation(description: "Operator image read suspended")
    let old = Task {
      await evidence.display(operatorKey) { _ in
        await withCheckedContinuation { continuation in
          finishRead = continuation
          entered.fulfill()
        }
      }
    }
    await fulfillment(of: [entered], timeout: 2)
    let suspended = try XCTUnwrap(finishRead)
    await evidence.display(creatorKey) { _ in bytes }
    let image = try XCTUnwrap(evidence.image(for: creatorKey))
    suspended.resume(returning: bytes)
    await old.value
    XCTAssertEqual(evidence.phase(for: creatorKey), .ready)
    XCTAssertTrue(evidence.image(for: creatorKey) === image)
    XCTAssertNil(evidence.image(for: operatorKey))
  }

  func testNativeViewsRenderAtWideSizesAcrossQueueStates() async throws {
    let home = MacApprovalPreviewFixture.seeded(.ovie)
    let stale = MacApprovalPreviewFixture.seeded(.ovie)
    stale.beginRefresh()
    stale.failRefresh()
    let empty = MacApprovalPreviewState(workspace: .ovie)
    empty.receive(.init(workspace: .ovie, sequence: 1, pending: []))
    let missingImage = MacApprovalPreviewFixture.seeded(.ovie)
    missingImage.move(by: 1)
    let card = try XCTUnwrap(home.selected)
    let revision = try XCTUnwrap(card.evidenceRevision)
    let key = MacApprovalEvidenceKey(workspace: home.workspace, cardID: card.id, revision: revision)
    let evidence = MacApprovalEvidence()
    await evidence.display(key) { _ in try MacApprovalEvidenceFixture.png() }
    XCTAssertEqual(evidence.phase(for: key), .ready)
    let corrupt = MacApprovalEvidence()
    await corrupt.display(key) { _ in Data("invalid raster".utf8) }
    XCTAssertEqual(corrupt.phase(for: key), .unavailable)
    try attach(MacDevelopmentView(content: .unavailable), named: "Default development baseline", width: 1512, height: 850)
    try attach(MacApprovalPreview(state: home, evidence: evidence), named: "Home ultrawide", width: 1720, height: 760)
    try attach(MacApprovalPreview(state: home, page: .inbox, evidence: evidence), named: "Inbox seven sample approvals", width: 1512, height: 850)
    try attach(MacApprovalPreview(state: stale, evidence: evidence), named: "Home stale retains approval", width: 1720, height: 760)
    try attach(MacApprovalPreview(state: empty), named: "Home confirmed empty", width: 1720, height: 760)
    try attach(MacApprovalPreview(state: missingImage), named: "Home image unavailable", width: 1720, height: 760)
    try attach(
      MacApprovalPreview(state: home, evidence: corrupt, readEvidence: { _ in Data("invalid raster".utf8) }),
      named: "Home corrupt image fallback",
      width: 1720,
      height: 760
    )
  }

  func testForegroundRequestsShareOneReadAndKeepTheMountedSelection() async throws {
    let state = MacApprovalPreviewFixture.seeded(.ovie)
    state.move(by: 1)
    let selected = try XCTUnwrap(state.selectedID)
    let initial = try XCTUnwrap(state.observation)
    var reads = 0
    let first = state.refresh { workspace in
      reads += 1
      return .init(workspace: workspace, sequence: 2, pending: Array(initial.pending.reversed()))
    }
    let second = state.refresh { _ in
      reads += 1
      return initial
    }

    XCTAssertEqual(state.status, .refreshing)
    XCTAssertEqual(state.pendingCount, 7)
    XCTAssertEqual(state.selectedID, selected)
    await first.value
    await second.value
    XCTAssertEqual(reads, 1)
    XCTAssertEqual(state.status, .current)
    XCTAssertEqual(state.selectedID, selected)
    XCTAssertEqual(state.observation?.sequence, 2)
  }

  func testCancelledScopeReadCannotPublishEvenIfItCompletes() async throws {
    let state = MacApprovalPreviewFixture.seeded(.ovie)
    let initial = try XCTUnwrap(state.observation)
    var result: CheckedContinuation<MacApprovalPreviewObservation, Never>?
    let entered = expectation(description: "The old workspace read suspended")
    let refresh = state.refresh { _ in
      await withCheckedContinuation { continuation in
        result = continuation
        entered.fulfill()
      }
    }

    await fulfillment(of: [entered], timeout: 2)
    let suspended = try XCTUnwrap(result)
    state.cancelRefresh()
    suspended.resume(returning: .init(workspace: .ovie, sequence: 2, pending: []))
    await refresh.value
    XCTAssertEqual(state.observation, initial)
    XCTAssertEqual(state.pendingCount, 7)
    XCTAssertEqual(state.selected, initial.pending[0])
    XCTAssertEqual(state.status, .stale)

    await state.refresh { _ in initial }.value
    XCTAssertEqual(state.status, .current)
  }

  func testLateRefreshFailureKeepsTheNewerObservationCurrent() async throws {
    let state = MacApprovalPreviewFixture.seeded(.ovie)
    let initial = try XCTUnwrap(state.observation)
    var completeRead: CheckedContinuation<Void, Never>?
    let entered = expectation(description: "The previous read suspended")
    let refresh = state.refresh { _ in
      await withCheckedContinuation { continuation in
        completeRead = continuation
        entered.fulfill()
      }
      throw CocoaError(.fileReadUnknown)
    }

    await fulfillment(of: [entered], timeout: 2)
    let suspended = try XCTUnwrap(completeRead)
    let changed = MacApprovalPreviewObservation(workspace: .ovie, sequence: 2, pending: Array(initial.pending.dropFirst()))
    state.receive(changed)
    suspended.resume()
    await refresh.value
    XCTAssertEqual(state.status, .current)
    XCTAssertEqual(state.observation, changed)
    XCTAssertEqual(state.pendingCount, 6)
  }

  func testMountedHomeKeepsEditorAndSelectionWhileApprovalFeedRefreshes() throws {
    let state = MacApprovalPreviewFixture.seeded(.ovie)
    let initial = try XCTUnwrap(state.observation)
    let originalCard = try XCTUnwrap(state.selected)
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1200, height: 760),
      styleMask: [.titled],
      backing: .buffered,
      defer: false
    )
    window.isReleasedWhenClosed = false
    defer { window.close() }
    let host = NSHostingView(rootView: MacApprovalPreview(state: state))
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    let editor = try XCTUnwrap(findEditor(in: host))
    XCTAssertFalse(window.isVisible)
    XCTAssertTrue(window.makeFirstResponder(editor))
    let draft = "Review the release cover"
    editor.insertText(draft, replacementRange: NSRange(location: NSNotFound, length: 0))
    let selection = NSRange(location: 7, length: 3)
    editor.setSelectedRange(selection)

    func assertRetained(_ status: MacApprovalPreviewState.Status, line: UInt = #line) {
      // Reevaluate the same hosted root, as the parent can do on a queue update.
      host.rootView = MacApprovalPreview(state: state)
      host.layoutSubtreeIfNeeded()
      XCTAssertEqual(state.status, status, line: line)
      XCTAssertTrue(findEditor(in: host) === editor, line: line)
      XCTAssertTrue(window.firstResponder === editor, line: line)
      XCTAssertEqual(editor.string, draft, line: line)
      XCTAssertEqual(editor.selectedRange(), selection, line: line)
      XCTAssertEqual(state.selected, originalCard, line: line)
      XCTAssertEqual(state.pendingCount, 7, line: line)
    }

    state.beginRefresh()
    assertRetained(.refreshing)
    state.failRefresh()
    assertRetained(.stale)
    state.receive(.init(workspace: .ovie, sequence: 2, pending: Array(initial.pending.reversed())))
    assertRetained(.current)
    XCTAssertEqual(state.selectedIndex, 6)
  }

  private func attach<V: View>(_ view: V, named name: String, width: Int, height: Int) throws {
    // The AppKit editor, menus and scroll views are absent from ImageRenderer.
    // A never-ordered window lays out the actual native controls offscreen.
    let frame = NSRect(x: 0, y: 0, width: width, height: height)
    let window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    defer { window.close() }
    let host = NSHostingView(rootView: view
      .frame(width: CGFloat(width), height: CGFloat(height))
      .environment(\.colorScheme, .dark))
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    host.displayIfNeeded()
    let bitmap = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
    host.cacheDisplay(in: host.bounds, to: bitmap)
    XCTAssertEqual(bitmap.size.width, CGFloat(width))
    XCTAssertEqual(bitmap.size.height, CGFloat(height))
    let data = try XCTUnwrap(bitmap.representation(using: .png, properties: [:]))
    let attachment = XCTAttachment(data: data, uniformTypeIdentifier: "public.png")
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }
}
#endif

@MainActor
private func findEditor(in view: NSView) -> MacComposerEditor? {
  if let editor = view as? MacComposerEditor { return editor }
  return view.subviews.lazy.compactMap { findEditor(in: $0) }.first
}
