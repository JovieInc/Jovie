import Foundation

public protocol MeetingTranscriber: Sendable {
  func transcribe(alignedAudio: DualChannelAudio) throws -> [TranscriptSegment]
}

public protocol MeetingSummarizer: Sendable {
  func summarize(title: String, segments: [TranscriptSegment]) -> MeetingSummaryStructured
}

public struct MeetingNotesPipelineResult: Sendable, Equatable {
  public var sessionID: String
  public var markdown: String
  public var html: String
  public var segments: [TranscriptSegment]

  public init(sessionID: String, markdown: String, html: String, segments: [TranscriptSegment]) {
    self.sessionID = sessionID
    self.markdown = markdown
    self.html = html
    self.segments = segments
  }
}

public struct MeetingNotesPipeline: Sendable {
  public var mixer: DualChannelMixer
  public var formatter: DiarizedTranscriptFormatter
  public var renderer: MeetingSummaryRenderer
  public var transcriber: MeetingTranscriber
  public var summarizer: MeetingSummarizer
  public var networkClient: NetworkClient
  public var networkLedger: NetworkActivityLedger

  public init(
    mixer: DualChannelMixer = DualChannelMixer(),
    formatter: DiarizedTranscriptFormatter = DiarizedTranscriptFormatter(),
    renderer: MeetingSummaryRenderer = MeetingSummaryRenderer(),
    transcriber: MeetingTranscriber,
    summarizer: MeetingSummarizer = LocalSummarizer(),
    networkClient: NetworkClient = OfflineNetworkClient(),
    networkLedger: NetworkActivityLedger = NetworkActivityLedger()
  ) {
    self.mixer = mixer
    self.formatter = formatter
    self.renderer = renderer
    self.transcriber = transcriber
    self.summarizer = summarizer
    self.networkClient = networkClient
    self.networkLedger = networkLedger
  }

  public func run(
    title: String,
    audio: DualChannelAudio,
    store: MeetingNotesSQLiteStore?
  ) throws -> MeetingNotesPipelineResult {
    networkLedger.reset()
    try assertOfflineGuard()

    let aligned = mixer.alignedChannels(from: audio)
    let segments = try transcriber.transcribe(alignedAudio: aligned)
    let transcriptMarkdown = formatter.markdown(from: segments)
    let summary = summarizer.summarize(title: title, segments: segments)
    let markdown = renderer.markdownDocument(
      title: title,
      summary: summary,
      transcriptMarkdown: transcriptMarkdown
    )
    let html = renderer.htmlDocument(
      title: title,
      summary: summary,
      transcriptMarkdown: transcriptMarkdown
    )

    let sessionID = UUID().uuidString.lowercased()
    if let store {
      let encoder = JSONEncoder()
      encoder.outputFormatting = [.sortedKeys]
      let transcriptData = try encoder.encode(segments)
      let transcriptJSON = String(decoding: transcriptData, as: UTF8.self)
      let record = MeetingSessionRecord(
        id: sessionID,
        createdAt: Date(),
        durationSeconds: aligned.durationSeconds,
        transcriptJSON: transcriptJSON,
        markdown: markdown,
        html: html
      )
      try store.insert(record)
    }

    try assertNoOutboundNetwork()

    return MeetingNotesPipelineResult(
      sessionID: sessionID,
      markdown: markdown,
      html: html,
      segments: segments
    )
  }

  private static let offlineGuardURL = URL(string: "https://invalid.local/offline-guard")!

  /// Probes the injected client; reachable network or recorded outbound attempts fail the run.
  private func assertOfflineGuard() throws {
    do {
      _ = try networkClient.fetchResource(at: Self.offlineGuardURL, ledger: networkLedger)
      throw MeetingNotesOfflineViolation.networkResponded
    } catch let violation as MeetingNotesOfflineViolation {
      throw violation
    } catch {
      // Expected rejection from OfflineNetworkClient and similar offline stubs.
    }
    try assertNoOutboundNetwork()
  }

  private func assertNoOutboundNetwork() throws {
    let count = networkLedger.totalOutboundRequests
    if count > 0 {
      throw MeetingNotesOfflineViolation.outboundNetworkUsed(requestCount: count)
    }
  }
}