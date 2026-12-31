import XCTest

@testable import MeetingNotesCore

final class DiarizedTranscriptFormatterTests: XCTestCase {
  func testMarkdownUsesMeAndRemoteLabels() {
    let segments = [
      TranscriptSegment(speaker: .remote, startSeconds: 1, endSeconds: 2, text: "Hello team."),
      TranscriptSegment(speaker: .me, startSeconds: 0, endSeconds: 1, text: "Thanks for joining."),
    ]
    let markdown = DiarizedTranscriptFormatter().markdown(from: segments)
    XCTAssertTrue(markdown.contains("**Me:** Thanks for joining."))
    XCTAssertTrue(markdown.contains("**Remote:** Hello team."))
    XCTAssertLessThan(
      markdown.range(of: "**Me:**")!.lowerBound,
      markdown.range(of: "**Remote:**")!.lowerBound
    )
  }
}