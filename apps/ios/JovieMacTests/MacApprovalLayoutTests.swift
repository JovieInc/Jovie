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

#if DEBUG
@MainActor
final class MacApprovalTraversalTests: XCTestCase {
  func testNavigationButtonsKeepTheirPositionsAcrossEvidenceStates() async throws {
    for page in [MacApprovalPreview.Page.home, .inbox] {
      for size in [NSSize(width: 1200, height: 760), NSSize(width: 640, height: 480)] {
        let state = MacApprovalPreviewFixture.seeded(.ovie)
        let first = try XCTUnwrap(state.selected)
        let key = MacApprovalEvidenceKey(
          workspace: .ovie, cardID: first.id, revision: try XCTUnwrap(first.evidenceRevision)
        )
        let evidence = MacApprovalEvidence()
        await evidence.display(key) { _ in try MacApprovalEvidenceFixture.png() }
        let image = try await approvalNavigationFrames(
          page: page, size: size, state: state, evidence: evidence
        )
        state.move(by: 1)
        let text = try await approvalNavigationFrames(
          page: page, size: size, state: state, evidence: evidence
        )
        state.move(by: -1)
        let corruptImage = Data("invalid PNG".utf8)
        let broken = MacApprovalEvidence()
        await broken.display(key) { _ in corruptImage }
        XCTAssertEqual(broken.phase(for: key), .unavailable)
        let fallback = try await approvalNavigationFrames(
          page: page, size: size, state: state, evidence: broken,
          readEvidence: { _ in corruptImage }
        )
        let scenario = "\(page.rawValue) at \(size.width) × \(size.height)"
        XCTAssertEqual(image, text, scenario)
        XCTAssertEqual(image, fallback, scenario)

        let startingCards = state.cards
        let added = (8...10).map { index in
          MacApprovalPreviewCard(id: "card-\(index)", question: "Card \(index)", recommendation: "Synthetic", evidenceRevision: nil)
        }
        state.receive(.init(workspace: .ovie, sequence: 2, pending: startingCards + added))
        state.select("card-9")
        let singleDigit = try await approvalNavigationFrames(
          page: page, size: size, state: state, evidence: evidence
        )
        state.move(by: 1)
        let doubleDigit = try await approvalNavigationFrames(
          page: page, size: size, state: state, evidence: evidence
        )
        XCTAssertEqual(image, singleDigit, scenario)
        XCTAssertEqual(singleDigit, doubleDigit, scenario)
      }
    }
  }

  private func approvalNavigationFrames(
    page: MacApprovalPreview.Page, size: NSSize, state: MacApprovalPreviewState, evidence: MacApprovalEvidence,
    readEvidence: @escaping @MainActor (MacApprovalEvidenceKey) async throws -> Data = { _ in
      try MacApprovalEvidenceFixture.png()
    }
  ) async throws -> [MacApprovalNavigationButton: CGRect] {
    let bounds = NSRect(origin: .zero, size: size)
    let window = NSWindow(contentRect: bounds, styleMask: [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    defer { window.close() }
    let measured = expectation(description: "Both approval navigation button frames")
    measured.expectedFulfillmentCount = 2
    var frames: [MacApprovalNavigationButton: CGRect] = [:]
    let host = NSHostingView(
      rootView: MacApprovalPreview(state: state, page: page, evidence: evidence, readEvidence: readEvidence)
        .frame(width: size.width, height: size.height)
        .environment(\.observeMacApprovalNavigationFrame, { button, frame in
          guard !frame.isEmpty else { return }
          if frames.updateValue(frame, forKey: button) == nil { measured.fulfill() }
        })
    )
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    host.displayIfNeeded()
    await fulfillment(of: [measured], timeout: 1)
    let previous = try XCTUnwrap(frames[.previous])
    let next = try XCTUnwrap(frames[.next])
    XCTAssertTrue(bounds.contains(previous))
    XCTAssertTrue(bounds.contains(next))
    XCTAssertFalse(previous.intersects(next))
    return frames
  }
}
#endif
