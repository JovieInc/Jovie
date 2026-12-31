import XCTest

@testable import MeetingNotesCore

final class MeetingNotesFixtureTests: XCTestCase {
  func testSixtySecondDualChannelFixtureAtTenTimesRealtime() throws {
    let audio = TestAudioFactory.dualChannelFixture(sampleRate: 16_000, durationSeconds: 60)
    XCTAssertEqual(audio.durationSeconds, 60, accuracy: 0.01)

    let transcriber = EnergyGateTranscriber(windowSeconds: 2)
    let pipeline = MeetingNotesPipeline(transcriber: transcriber)
    let tempDB = FileManager.default.temporaryDirectory
      .appendingPathComponent("meeting-notes-fixture-\(UUID().uuidString).sqlite")
    defer { try? FileManager.default.removeItem(at: tempDB) }
    let store = try MeetingNotesSQLiteStore(databaseURL: tempDB)

    let started = CFAbsoluteTimeGetCurrent()
    let result = try pipeline.run(title: "Fixture call", audio: audio, store: store)
    let elapsed = CFAbsoluteTimeGetCurrent() - started
    XCTAssertLessThan(elapsed, 6, "Expected ≥10× realtime (<6s for 60s audio), got \(elapsed)s")

    XCTAssertTrue(result.segments.contains { $0.speaker == .me })
    XCTAssertTrue(result.segments.contains { $0.speaker == .remote })
    XCTAssertTrue(result.markdown.contains("**Me:**"))
    XCTAssertTrue(result.markdown.contains("**Remote:**"))
    XCTAssertTrue(result.html.contains("<!doctype html>"))
    XCTAssertTrue(result.html.contains("Me:</strong>"))

    let persisted = try XCTUnwrap(try store.fetch(id: result.sessionID))
    XCTAssertFalse(persisted.markdown.isEmpty)
    XCTAssertFalse(persisted.html.isEmpty)
  }
}