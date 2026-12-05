import Foundation
import Testing
@testable import Jovie

struct PhotoSwipeLedgerTests {
  private func verdict(_ key: String, _ kind: PhotoSwipeVerdict.Kind, at date: Date) -> PhotoSwipeVerdict {
    PhotoSwipeVerdict(assetKey: key, kind: kind, decidedAt: date, score: 0.5, engine: "coreimage-auto/v1")
  }

  private func keep(_ key: String, at date: Date) -> PhotoSwipePendingKeep {
    PhotoSwipePendingKeep(assetKey: key, decidedAt: date, editedFileName: "\(key).jpg", filters: ["CIVibrance"])
  }

  @Test func photosIsALibraryHome() {
    #expect(LibraryHome.photos.title == "Photos")
    #expect(LibraryHome.photos.accessibilityIdentifier == "library-home-photos")
  }

  @Test func assetKeyIsSaltedAndStable() {
    let ledger = PhotoSwipeLedger(salt: "salt-a")
    let other = PhotoSwipeLedger(salt: "salt-b")
    let key = ledger.assetKey(for: "ABC/L0/001")
    #expect(key == ledger.assetKey(for: "ABC/L0/001"))
    #expect(key != other.assetKey(for: "ABC/L0/001"))
    #expect(key.count == 64)
    #expect(!key.contains("ABC"))
  }

  @Test func keepThenUndoInsideWindowLeavesNothingToUpload() {
    var ledger = PhotoSwipeLedger(salt: "s")
    let start = Date(timeIntervalSince1970: 1_000_000)
    let key = ledger.assetKey(for: "photo-1")
    ledger.record(verdict(key, .keep, at: start), keep: keep(key, at: start))
    #expect(ledger.keptCount == 1)
    #expect(ledger.hasDecided(localIdentifier: "photo-1"))

    let undone = ledger.undoLast(now: start.addingTimeInterval(30))
    #expect(undone?.fileToDelete == "\(key).jpg")
    #expect(ledger.keptCount == 0)
    #expect(ledger.verdicts.isEmpty)
    #expect(!ledger.hasDecided(localIdentifier: "photo-1"))
    #expect(ledger.keepsReadyToLeaveDevice(now: start.addingTimeInterval(3_600)).isEmpty)
  }

  @Test func keepsLeaveDeviceOnlyAfterUndoWindowCloses() {
    var ledger = PhotoSwipeLedger(salt: "s")
    let start = Date(timeIntervalSince1970: 1_000_000)
    ledger.record(verdict("k1", .keep, at: start), keep: keep("k1", at: start))
    ledger.record(verdict("p1", .pass, at: start), keep: nil)

    #expect(ledger.keepsReadyToLeaveDevice(now: start.addingTimeInterval(60)).isEmpty)
    let ready = ledger.keepsReadyToLeaveDevice(now: start.addingTimeInterval(PhotoSwipeLedger.undoWindow))
    #expect(ready.map(\.assetKey) == ["k1"])
    #expect(ledger.verdicts.count == 2)
  }

  @Test func undoIsRefusedAfterWindowCloses() {
    var ledger = PhotoSwipeLedger(salt: "s")
    let start = Date(timeIntervalSince1970: 1_000_000)
    ledger.record(verdict("k1", .keep, at: start), keep: keep("k1", at: start))
    #expect(ledger.undoLast(now: start.addingTimeInterval(PhotoSwipeLedger.undoWindow + 1)) == nil)
    #expect(ledger.keptCount == 1)
  }

  @Test func passUndoDeletesNoFile() {
    var ledger = PhotoSwipeLedger(salt: "s")
    let start = Date(timeIntervalSince1970: 1_000_000)
    ledger.record(verdict("p1", .pass, at: start), keep: nil)
    let undone = ledger.undoLast(now: start)
    #expect(undone?.verdict.kind == .pass)
    #expect(undone?.fileToDelete == nil)
  }

  @Test func ledgerRoundTripsThroughStorage() throws {
    let dir = FileManager.default.temporaryDirectory
      .appendingPathComponent("photo-swipe-\(UUID().uuidString)", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: dir) }
    let storage = PhotoSwipeStorage(directory: dir)
    var ledger = PhotoSwipeLedger(salt: "s")
    let start = Date(timeIntervalSince1970: 1_000_000)
    ledger.record(verdict("k1", .keep, at: start), keep: keep("k1", at: start))
    try storage.save(ledger)
    #expect(storage.loadLedger() == ledger)
  }
}
