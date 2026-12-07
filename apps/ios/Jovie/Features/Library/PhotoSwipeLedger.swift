import CryptoKit
import Foundation

/// One swipe on one photo. `assetKey` is a salted hash of the PhotoKit
/// local identifier, so the log never carries the raw identifier.
struct PhotoSwipeVerdict: Codable, Equatable, Sendable {
  enum Kind: String, Codable, Sendable {
    case keep
    case pass
  }

  let assetKey: String
  let kind: Kind
  let decidedAt: Date
  let score: Double
  let engine: String
}

/// A kept edit waiting on the phone. It becomes eligible to leave the
/// device only after its undo window closes, so Keep -> Undo inside the
/// window never sends a photo byte anywhere (JOV-16623).
struct PhotoSwipePendingKeep: Codable, Equatable, Sendable {
  let assetKey: String
  let decidedAt: Date
  let editedFileName: String
  let filters: [String]
}

/// Local, durable record of the swipe deck: every verdict (eval data for
/// JOV-16624), the kept edits, and which assets were already shown.
struct PhotoSwipeLedger: Codable, Equatable, Sendable {
  static let undoWindow: TimeInterval = 10 * 60

  private(set) var salt: String
  private(set) var verdicts: [PhotoSwipeVerdict] = []
  private(set) var pendingKeeps: [PhotoSwipePendingKeep] = []
  private(set) var decidedKeys: Set<String> = []

  init(salt: String = UUID().uuidString) {
    self.salt = salt
  }

  func assetKey(for localIdentifier: String) -> String {
    let digest = SHA256.hash(data: Data((salt + "|" + localIdentifier).utf8))
    return digest.map { String(format: "%02x", $0) }.joined()
  }

  func hasDecided(localIdentifier: String) -> Bool {
    decidedKeys.contains(assetKey(for: localIdentifier))
  }

  var keptCount: Int { pendingKeeps.count }

  mutating func record(_ verdict: PhotoSwipeVerdict, keep: PhotoSwipePendingKeep?) {
    verdicts.append(verdict)
    decidedKeys.insert(verdict.assetKey)
    if verdict.kind == .keep, let keep {
      pendingKeeps.append(keep)
    }
  }

  /// Undoes the most recent verdict while its window is open. Returns the
  /// edited file to delete when the undone verdict was a keep.
  @discardableResult
  mutating func undoLast(now: Date = Date()) -> (verdict: PhotoSwipeVerdict, fileToDelete: String?)? {
    guard let last = verdicts.last,
          now.timeIntervalSince(last.decidedAt) < Self.undoWindow
    else { return nil }
    verdicts.removeLast()
    decidedKeys.remove(last.assetKey)
    var file: String?
    if let index = pendingKeeps.lastIndex(where: { $0.assetKey == last.assetKey }) {
      file = pendingKeeps[index].editedFileName
      pendingKeeps.remove(at: index)
    }
    return (last, file)
  }

  /// Keeps whose undo window has closed. Only these may ever be uploaded.
  func keepsReadyToLeaveDevice(now: Date = Date()) -> [PhotoSwipePendingKeep] {
    pendingKeeps.filter { now.timeIntervalSince($0.decidedAt) >= Self.undoWindow }
  }
}

/// Reads and writes the ledger and kept edits in Application Support.
/// Callers run these off the main actor.
struct PhotoSwipeStorage: Sendable {
  let directory: URL

  static func standard() throws -> PhotoSwipeStorage {
    let base = try FileManager.default.url(
      for: .applicationSupportDirectory,
      in: .userDomainMask,
      appropriateFor: nil,
      create: true
    )
    let directory = base.appendingPathComponent("PhotoSwipe", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    return PhotoSwipeStorage(directory: directory)
  }

  private var ledgerURL: URL { directory.appendingPathComponent("ledger.json") }

  func loadLedger() -> PhotoSwipeLedger {
    guard let data = FileManager.default.contents(atPath: ledgerURL.path),
          let ledger = try? JSONDecoder().decode(PhotoSwipeLedger.self, from: data)
    else { return PhotoSwipeLedger() }
    return ledger
  }

  func save(_ ledger: PhotoSwipeLedger) throws {
    let data = try JSONEncoder().encode(ledger)
    try data.write(to: ledgerURL, options: [.atomic, .completeFileProtection])
  }

  func writeEdited(_ jpeg: Data, name: String) throws {
    try jpeg.write(
      to: directory.appendingPathComponent(name),
      options: [.atomic, .completeFileProtection]
    )
  }

  func deleteEdited(name: String) {
    try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
  }
}
