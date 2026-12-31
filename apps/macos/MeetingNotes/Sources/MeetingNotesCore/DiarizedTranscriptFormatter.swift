import Foundation

public struct DiarizedTranscriptFormatter: Sendable {
  public init() {}

  public func markdown(from segments: [TranscriptSegment]) -> String {
    guard !segments.isEmpty else { return "" }
    var lines: [String] = []
    lines.reserveCapacity(segments.count)
    for segment in segments.sorted(by: { $0.startSeconds < $1.startSeconds }) {
      let label = "**\(segment.speaker.rawValue):**"
      let text = segment.text.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !text.isEmpty else { continue }
      lines.append("\(label) \(text)")
    }
    return lines.joined(separator: "\n\n")
  }

  public func plainText(from segments: [TranscriptSegment]) -> String {
    segments
      .sorted(by: { $0.startSeconds < $1.startSeconds })
      .map { "\($0.speaker.rawValue): \($0.text.trimmingCharacters(in: .whitespacesAndNewlines))" }
      .filter { !$0.hasSuffix(": ") }
      .joined(separator: "\n")
  }
}