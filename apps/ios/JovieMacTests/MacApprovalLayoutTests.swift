import AppKit
import SwiftUI
import XCTest
@testable import JovieMac

@MainActor
final class MacApprovalEvidenceSlotTests: XCTestCase {
  func testAnnouncedEvidenceKeepsTheSameImageSlotAcrossPhases() async throws {
    let key = MacApprovalEvidenceKey(workspace: .ovie, cardID: "fixture", revision: "visual-revision")
    let evidence = MacApprovalEvidence()
    let host = NSHostingView(rootView: MacApprovalEvidenceSlot(key: key, evidence: evidence))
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
  }
}

#if DEBUG
@MainActor
final class MacApprovalTraversalTests: XCTestCase {
  func testTextOnlyApprovalOmitsImageSlotOnHomeAndInbox() async throws {
    let size = NSSize(width: 1200, height: 760)
    for page in [MacApprovalPreview.Page.home, .inbox] {
      let state = MacApprovalPreviewState(workspace: .ovie)
      state.receive(.init(workspace: .ovie, sequence: 1, pending: [
        .init(id: "attached", question: "Review this approval?", recommendation: "Review", evidenceRevision: "v1"),
        .init(id: "text-only", question: "Review this approval?", recommendation: "Review", evidenceRevision: nil)
      ]))

      let attached = try await approvalLayout(page: page, size: size, state: state, evidence: MacApprovalEvidence()) { _ in
        throw CocoaError(.fileReadCorruptFile)
      }
      state.select("text-only")
      let textOnly = try await approvalLayout(page: page, size: size, state: state, evidence: MacApprovalEvidence()) { _ in
        XCTFail("A text-only approval must not request an image")
        return Data()
      }
      XCTAssertEqual(
        attached.cardHeight - textOnly.cardHeight, 182 + JovieSpacing.large, accuracy: 0.5, page.rawValue
      )
    }
  }

  func testNextApprovalKeepsItsPositionAcrossEvidenceStates() async throws {
    for page in [MacApprovalPreview.Page.home, .inbox] {
      for size in [NSSize(width: 1200, height: 760), NSSize(width: 640, height: 480)] {
        let state = MacApprovalPreviewFixture.seeded(.ovie)
        let first = try XCTUnwrap(state.selected)
        let key = MacApprovalEvidenceKey(
          workspace: .ovie, cardID: first.id, revision: try XCTUnwrap(first.evidenceRevision)
        )
        let evidence = MacApprovalEvidence()
        await evidence.display(key) { _ in try MacApprovalEvidenceFixture.png() }
        let image = try await approvalLayout(
          page: page, size: size, state: state, evidence: evidence
        )
        state.move(by: 1)
        let text = try await approvalLayout(
          page: page, size: size, state: state, evidence: evidence
        )
        state.move(by: -1)
        let broken = MacApprovalEvidence()
        await broken.display(key) { _ in throw CocoaError(.fileReadCorruptFile) }
        let fallback = try await approvalLayout(
          page: page, size: size, state: state, evidence: broken,
          readEvidence: { _ in throw CocoaError(.fileReadCorruptFile) }
        )
        let scenario = "\(page.rawValue) at \(size.width) × \(size.height)"
        XCTAssertEqual(image.nextFrame, text.nextFrame, scenario)
        XCTAssertEqual(image.nextFrame, fallback.nextFrame, scenario)

        let startingCards = state.cards
        let added = (8...10).map { index in
          MacApprovalPreviewCard(id: "card-\(index)", question: "Card \(index)", recommendation: "Synthetic", evidenceRevision: nil)
        }
        state.receive(.init(workspace: .ovie, sequence: 2, pending: startingCards + added))
        state.select("card-9")
        let singleDigit = try await approvalLayout(
          page: page, size: size, state: state, evidence: evidence
        )
        state.move(by: 1)
        let doubleDigit = try await approvalLayout(
          page: page, size: size, state: state, evidence: evidence
        )
        XCTAssertEqual(image.nextFrame, singleDigit.nextFrame, scenario)
        XCTAssertEqual(singleDigit.nextFrame, doubleDigit.nextFrame, scenario)
      }
    }
  }

  private func approvalLayout(
    page: MacApprovalPreview.Page, size: NSSize, state: MacApprovalPreviewState, evidence: MacApprovalEvidence,
    readEvidence: @escaping @MainActor (MacApprovalEvidenceKey) async throws -> Data = { _ in
      try MacApprovalEvidenceFixture.png()
    }
  ) async throws -> (nextFrame: CGRect, cardHeight: CGFloat) {
    let bounds = NSRect(origin: .zero, size: size)
    let window = NSWindow(contentRect: bounds, styleMask: [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    defer { window.close() }
    let measured = expectation(description: "Next approval frame")
    let cardMeasured = expectation(description: "Approval card height")
    var frame: CGRect?
    var cardHeight: CGFloat?
    let host = NSHostingView(
      rootView: MacApprovalPreview(state: state, page: page, evidence: evidence, readEvidence: readEvidence)
        .frame(width: size.width, height: size.height)
        .environment(\.observeMacApprovalNextFrame, { nextFrame in
          guard !nextFrame.isEmpty else { return }
          if frame == nil { measured.fulfill() }
          frame = nextFrame
        })
        .environment(\.observeMacApprovalCardHeight, { height in
          guard height > 0 else { return }
          if cardHeight == nil { cardMeasured.fulfill() }
          cardHeight = height
        })
    )
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    host.displayIfNeeded()
    await fulfillment(of: [measured, cardMeasured], timeout: 1)
    let actual = try XCTUnwrap(frame)
    XCTAssertTrue(bounds.contains(actual))
    return (actual, try XCTUnwrap(cardHeight))
  }
}
#endif
