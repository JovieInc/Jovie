import XCTest

@testable import MeetingNotesCore

final class NetworkIsolationTests: XCTestCase {
  func testOfflinePipelineRecordsNoOutboundNetwork() throws {
    let ledger = NetworkActivityLedger()
    let pipeline = MeetingNotesPipeline(
      transcriber: EnergyGateTranscriber(windowSeconds: 5),
      networkLedger: ledger
    )
    let audio = DualChannelAudio(
      sampleRate: 16_000,
      me: TestAudioFactory.tone(sampleRate: 16_000, seconds: 2, frequency: 440),
      remote: []
    )
    let result = try pipeline.run(title: "Isolation", audio: audio, store: nil)
    XCTAssertFalse(result.markdown.isEmpty)
    XCTAssertEqual(ledger.totalOutboundRequests, 0)
  }
}