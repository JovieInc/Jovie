import Foundation

public struct TranscriptSegment: Codable, Sendable, Equatable {
  public var speaker: MeetingSpeaker
  public var startSeconds: Double
  public var endSeconds: Double
  public var text: String

  public init(
    speaker: MeetingSpeaker,
    startSeconds: Double,
    endSeconds: Double,
    text: String
  ) {
    self.speaker = speaker
    self.startSeconds = startSeconds
    self.endSeconds = endSeconds
    self.text = text
  }
}

public struct DualChannelAudio: Sendable, Equatable {
  public var sampleRate: Int
  public var me: [Float]
  public var remote: [Float]

  public init(sampleRate: Int, me: [Float], remote: [Float]) {
    self.sampleRate = sampleRate
    self.me = me
    self.remote = remote
  }

  public var durationSeconds: Double {
    guard sampleRate > 0 else { return 0 }
    let frames = max(me.count, remote.count)
    return Double(frames) / Double(sampleRate)
  }
}

public struct MeetingSummaryStructured: Codable, Sendable, Equatable {
  public var title: String
  public var oneLineSummary: String
  public var decisions: [String]
  public var actionItems: [String]
  public var openQuestions: [String]

  public init(
    title: String,
    oneLineSummary: String,
    decisions: [String],
    actionItems: [String],
    openQuestions: [String]
  ) {
    self.title = title
    self.oneLineSummary = oneLineSummary
    self.decisions = decisions
    self.actionItems = actionItems
    self.openQuestions = openQuestions
  }
}