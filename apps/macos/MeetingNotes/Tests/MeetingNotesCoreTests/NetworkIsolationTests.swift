import XCTest

@testable import MeetingNotesCore

private struct SuccessNetworkClient: NetworkClient, Sendable {
  func fetchResource(at url: URL, ledger: NetworkActivityLedger) throws -> Data {
    ledger.recordOutboundRequest()
    return Data([1])
  }
}

private struct RecordingThrowingNetworkClient: NetworkClient, Sendable {
  func fetchResource(at url: URL, ledger: NetworkActivityLedger) throws -> Data {
    ledger.recordOutboundRequest()
    throw NSError(domain: "test", code: 0)
  }
}

final class NetworkIsolationTests: XCTestCase {
  private func sampleAudio() -> DualChannelAudio {
    DualChannelAudio(
      sampleRate: 16_000,
      me: TestAudioFactory.tone(sampleRate: 16_000, seconds: 2, frequency: 440),
      remote: []
    )
  }

  func testOfflinePipelineRecordsNoOutboundNetwork() throws {
    let ledger = NetworkActivityLedger()
    let pipeline = MeetingNotesPipeline(
      transcriber: EnergyGateTranscriber(windowSeconds: 5),
      networkLedger: ledger
    )
    let result = try pipeline.run(title: "Isolation", audio: sampleAudio(), store: nil)
    XCTAssertFalse(result.markdown.isEmpty)
    XCTAssertEqual(ledger.totalOutboundRequests, 0)
  }

  func testPipelineRejectsNetworkClientThatReturnsData() {
    let pipeline = MeetingNotesPipeline(
      transcriber: EnergyGateTranscriber(windowSeconds: 5),
      networkClient: SuccessNetworkClient()
    )
    assertThrows(error: MeetingNotesOfflineViolation.networkResponded) {
      _ = try pipeline.run(title: "Leak", audio: sampleAudio(), store: nil)
    }
  }

  func testPipelineRejectsNetworkClientThatRecordsOutbound() {
    let pipeline = MeetingNotesPipeline(
      transcriber: EnergyGateTranscriber(windowSeconds: 5),
      networkClient: RecordingThrowingNetworkClient()
    )
    assertThrows(error: MeetingNotesOfflineViolation.outboundNetworkUsed(requestCount: 1)) {
      _ = try pipeline.run(title: "Leak", audio: sampleAudio(), store: nil)
    }
  }
}

private func assertThrows<T: Error & Equatable>(
  error expected: T,
  _ body: () throws -> Void,
  file: StaticString = #filePath,
  line: UInt = #line
) {
  do {
    try body()
    XCTFail("Expected \(expected)", file: file, line: line)
  } catch let actual as T {
    XCTAssertEqual(actual, expected, file: file, line: line)
  } catch {
    XCTFail("Unexpected error: \(error)", file: file, line: line)
  }
}