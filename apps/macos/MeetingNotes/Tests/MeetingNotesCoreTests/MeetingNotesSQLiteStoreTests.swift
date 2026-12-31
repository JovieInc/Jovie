import XCTest

@testable import MeetingNotesCore

final class MeetingNotesSQLiteStoreTests: XCTestCase {
  func testRoundTripSessionRecord() throws {
    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent("meeting-notes-\(UUID().uuidString).sqlite")
    defer { try? FileManager.default.removeItem(at: url) }

    let store = try MeetingNotesSQLiteStore(databaseURL: url)
    let record = MeetingSessionRecord(
      id: "session-1",
      createdAt: Date(timeIntervalSince1970: 1_735_000_000),
      durationSeconds: 60,
      transcriptJSON: #"{"speaker":"Me"}"#,
      markdown: "# Notes",
      html: "<html></html>"
    )
    try store.insert(record)
    let loaded = try XCTUnwrap(try store.fetch(id: "session-1"))
    XCTAssertEqual(loaded, record)
  }
}