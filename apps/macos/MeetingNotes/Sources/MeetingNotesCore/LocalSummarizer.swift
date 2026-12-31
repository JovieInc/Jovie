import Foundation

/// Deterministic on-device summary placeholder until Apple Foundation Models / mlx-swift-lm wiring lands.
public struct LocalSummarizer: MeetingSummarizer, Sendable {
  public init() {}

  public func summarize(
    title: String,
    segments: [TranscriptSegment]
  ) -> MeetingSummaryStructured {
    let speakers = Set(segments.map(\.speaker))
    let remoteLines = segments.filter { $0.speaker == .remote }.count
    let meLines = segments.filter { $0.speaker == .me }.count
    let oneLine =
      "Local notes for \(title): \(segments.count) labeled turns (\(meLines) Me, \(remoteLines) Remote)."
    var actions: [String] = []
    if speakers.contains(.remote) {
      actions.append("Follow up on Remote-side commitments from the call.")
    }
    if speakers.contains(.me) {
      actions.append("Review Me-channel asks before the next meeting.")
    }
    return MeetingSummaryStructured(
      title: title,
      oneLineSummary: oneLine,
      decisions: [],
      actionItems: actions,
      openQuestions: segments.isEmpty ? ["No speech detected in fixture audio."] : []
    )
  }
}