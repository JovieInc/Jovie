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
