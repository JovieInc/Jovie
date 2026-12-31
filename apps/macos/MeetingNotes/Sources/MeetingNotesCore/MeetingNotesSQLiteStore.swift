import Foundation
import SQLite3

private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

public struct MeetingSessionRecord: Codable, Sendable, Equatable {
  public var id: String
  public var createdAt: Date
  public var durationSeconds: Double
  public var transcriptJSON: String
  public var markdown: String
  public var html: String

  public init(
    id: String,
    createdAt: Date,
    durationSeconds: Double,
    transcriptJSON: String,
    markdown: String,
    html: String
  ) {
    self.id = id
    self.createdAt = createdAt
    self.durationSeconds = durationSeconds
    self.transcriptJSON = transcriptJSON
    self.markdown = markdown
    self.html = html
  }
}

public final class MeetingNotesSQLiteStore: @unchecked Sendable {
  private var db: OpaquePointer?

  public init(databaseURL: URL) throws {
    var handle: OpaquePointer?
    let flags = SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE | SQLITE_OPEN_FULLMUTEX
    let code = sqlite3_open_v2(databaseURL.path, &handle, flags, nil)
    guard code == SQLITE_OK, let handle else {
      throw Self.databaseError(code, message: "open \(databaseURL.path)")
    }
    db = handle
    try exec(
      """
      CREATE TABLE IF NOT EXISTS meeting_sessions (
        id TEXT PRIMARY KEY NOT NULL,
        created_at REAL NOT NULL,
        duration_seconds REAL NOT NULL,
        transcript_json TEXT NOT NULL,
        markdown TEXT NOT NULL,
        html TEXT NOT NULL
      );
      """
    )
  }

  deinit {
    if let db {
      sqlite3_close(db)
    }
  }

  public func insert(_ record: MeetingSessionRecord) throws {
    let sql = """
      INSERT INTO meeting_sessions
      (id, created_at, duration_seconds, transcript_json, markdown, html)
      VALUES (?, ?, ?, ?, ?, ?);
      """
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let statement else {
      throw Self.databaseError(sqlite3_errcode(db), message: "prepare insert")
    }
    defer { sqlite3_finalize(statement) }

    try bindText(record.id, index: 1, statement: statement)
    sqlite3_bind_double(statement, 2, record.createdAt.timeIntervalSince1970)
    sqlite3_bind_double(statement, 3, record.durationSeconds)
    try bindText(record.transcriptJSON, index: 4, statement: statement)
    try bindText(record.markdown, index: 5, statement: statement)
    try bindText(record.html, index: 6, statement: statement)

    let step = sqlite3_step(statement)
    guard step == SQLITE_DONE else {
      throw Self.databaseError(sqlite3_errcode(db), message: "insert step")
    }
  }

  public func fetch(id: String) throws -> MeetingSessionRecord? {
    let sql = """
      SELECT id, created_at, duration_seconds, transcript_json, markdown, html
      FROM meeting_sessions WHERE id = ? LIMIT 1;
      """
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let statement else {
      throw Self.databaseError(sqlite3_errcode(db), message: "prepare fetch")
    }
    defer { sqlite3_finalize(statement) }
    try bindText(id, index: 1, statement: statement)
    guard sqlite3_step(statement) == SQLITE_ROW else { return nil }

    let idText = String(cString: sqlite3_column_text(statement, 0))
    let created = Date(timeIntervalSince1970: sqlite3_column_double(statement, 1))
    let duration = sqlite3_column_double(statement, 2)
    let transcript = String(cString: sqlite3_column_text(statement, 3))
    let markdown = String(cString: sqlite3_column_text(statement, 4))
    let html = String(cString: sqlite3_column_text(statement, 5))
    return MeetingSessionRecord(
      id: idText,
      createdAt: created,
      durationSeconds: duration,
      transcriptJSON: transcript,
      markdown: markdown,
      html: html
    )
  }

  private func exec(_ sql: String) throws {
    var errorMessage: UnsafeMutablePointer<CChar>?
    let code = sqlite3_exec(db, sql, nil, nil, &errorMessage)
    guard code == SQLITE_OK else {
      let message = errorMessage.map { String(cString: $0) } ?? "exec failed"
      if let errorMessage { sqlite3_free(errorMessage) }
      throw NSError(domain: "MeetingNotes", code: Int(code), userInfo: [
        NSLocalizedDescriptionKey: message,
      ])
    }
  }

  private func bindText(_ value: String, index: Int32, statement: OpaquePointer?) throws {
    let code = value.withCString { pointer in
      sqlite3_bind_text(statement, index, pointer, -1, SQLITE_TRANSIENT)
    }
    guard code == SQLITE_OK else {
      throw Self.databaseError(code, message: "bind text")
    }
  }

  private static func databaseError(_ code: Int32, message: String) -> NSError {
    NSError(
      domain: "MeetingNotes",
      code: Int(code),
      userInfo: [NSLocalizedDescriptionKey: message]
    )
  }
}