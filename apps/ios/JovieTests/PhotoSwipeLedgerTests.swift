import Foundation
import ImageIO
import UIKit
import Testing
@testable import Jovie

struct PhotoSwipeLedgerTests {
  private func verdict(_ key: String, _ kind: PhotoSwipeVerdict.Kind, at date: Date) -> PhotoSwipeVerdict {
    PhotoSwipeVerdict(assetKey: key, kind: kind, decidedAt: date, score: 0.5, engine: "coreimage-auto/v1")
  }

  private func keep(_ key: String, at date: Date) -> PhotoSwipePendingKeep {
    PhotoSwipePendingKeep(assetKey: key, decidedAt: date, fileName: "\(key).plist", filters: ["CIVibrance"])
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

    let undone = ledger.undoLast(now: start.addingTimeInterval(2))
    #expect(undone?.fileToDelete == "\(key).plist")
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

    #expect(ledger.keepsReadyToLeaveDevice(now: start.addingTimeInterval(2)).isEmpty)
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

  @Test func passedPhotoRemainsSeenAfterRelaunchAndDoesNotUseTomorrowsBudget() throws {
    let now = Date(timeIntervalSince1970: 1_000_000)
    let tomorrow = try #require(Calendar.current.date(byAdding: .day, value: 1, to: now))
    var ledger = PhotoSwipeLedger(salt: "s")
    let key = ledger.assetKey(for: "photo")
    ledger.record(verdict(key, .pass, at: now), keep: nil)

    let encoded = try JSONEncoder().encode(ledger)
    #expect(!String(decoding: encoded, as: UTF8.self).contains("salt"))
    let restored = try JSONDecoder().decode(PhotoSwipeLedger.self, from: encoded)
    #expect(restored.decidedKeys.contains(key))
    #expect(restored.remainingToday(now: now) == 14)
    #expect(restored.remainingToday(now: tomorrow) == 15)
  }

  @Test func rankerV2WeightsAestheticsAndFaceQuality() {
    #expect(PhotoDeckRenderer.rankerVersion == "v2")
    #expect(PhotoDeckRenderer.rank(aesthetics: 0.5, faceQuality: 0.9)
      > PhotoDeckRenderer.rank(aesthetics: 0.6, faceQuality: 0.1))
    #expect(PhotoScore(aesthetics: 0.5, faceQuality: nil).total == PhotoDeckRenderer.rank(aesthetics: 0.5, faceQuality: 0))
  }

  @Test func weakShotsNeverPassTheQualityFloor() {
    #expect(PhotoDeckRenderer.passesQualityFloor(PhotoScore(aesthetics: 0.1, faceQuality: nil)))
    #expect(PhotoDeckRenderer.passesQualityFloor(PhotoScore(aesthetics: PhotoDeckRenderer.minAesthetics, faceQuality: nil)))
    // A sharp face does not rescue a weak frame.
    #expect(!PhotoDeckRenderer.passesQualityFloor(PhotoScore(aesthetics: -0.6, faceQuality: 0.95)))
  }

  @Test func cardReasonShowsRankScoresAndEdits() {
    let score = PhotoScore(aesthetics: 0.62, faceQuality: 0.74)
    #expect(score.qualityPoints == 81)
    #expect(score.facePoints == 74)
    #expect(PhotoReason.scoreLine(score, rank: 3, of: 87) == "Ranked 3 of 87 · Quality 81 · Face 74")
    #expect(PhotoReason.scoreLine(PhotoScore(aesthetics: -1, faceQuality: nil), rank: 1, of: 1)
      == "Ranked 1 of 1 · Quality 0 · No face")
    #expect(PhotoReason.editLine(["CIVibrance", "CIToneCurve"]) == "Auto-enhance: vibrance, contrast")
    #expect(PhotoReason.editLine([]) == "No edits needed")
    #expect(PhotoReason.filterName("CISharpenLuminance") == "sharpenluminance")
  }

  @Test func deckSummarySaysWhereThePhotosCameFromAndWhatWasSkipped() throws {
    let calendar = Calendar(identifier: .gregorian)
    let until = try #require(calendar.date(from: DateComponents(year: 2026, month: 12, day: 17, hour: 12)))
    let since = try #require(calendar.date(byAdding: .day, value: -30, to: until))
    var summary = PhotoDeckSummary(since: since, until: until)
    summary.found = 40
    summary.screenshots = 5
    summary.alreadySwiped = 3
    summary.checked = 32
    summary.documents = 1
    summary.duplicates = 2
    summary.weak = 4
    summary.picked = 15
    #expect(summary.sourceLine.hasPrefix("From Apple Photos on this iPhone, "))
    #expect(summary.countLine == "Scored 32 photos, picked 15")
    #expect(summary.skippedLine
      == "Skipped 5 screenshots, 3 already swiped, 1 document or receipt, 2 near-duplicates and 4 weak shots.")

    summary.found = 300
    summary.checked = PhotoDeckRenderer.maxScored
    #expect(summary.countLine == "Scored the newest 120 of 292 photos, picked 15")

    let clean = PhotoDeckSummary(since: since, until: until)
    #expect(clean.skippedLine == nil)
  }

  @Test func duplicateDetectionUsesBurstOrFeatureDistance() {
    #expect(PhotoDeckRenderer.isNearDuplicate("burst", "burst", distance: nil))
    #expect(PhotoDeckRenderer.isNearDuplicate(nil, nil, distance: 0.2))
    #expect(!PhotoDeckRenderer.isNearDuplicate(nil, nil, distance: nil))
    #expect(!PhotoDeckRenderer.isNearDuplicate("burst", "another", distance: 0.5))
  }

  @Test func jpegExportDoesNotCopySourceMetadata() throws {
    let image = UIGraphicsImageRenderer(size: CGSize(width: 16, height: 24)).image { context in
      context.cgContext.setFillColor(UIColor.orange.cgColor)
      context.cgContext.fill(CGRect(x: 0, y: 0, width: 16, height: 24))
    }
    let fixture = NSMutableData()
    let pixels = try #require(image.cgImage)
    let destination = try #require(CGImageDestinationCreateWithData(fixture as CFMutableData, "public.jpeg" as CFString, 1, nil))
    CGImageDestinationAddImage(destination, pixels, [
      kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: "2026:12:05 09:00:00"],
      kCGImagePropertyGPSDictionary: [
        kCGImagePropertyGPSLatitude: 30, kCGImagePropertyGPSLatitudeRef: "N",
        kCGImagePropertyGPSLongitude: 96, kCGImagePropertyGPSLongitudeRef: "W",
      ],
    ] as CFDictionary)
    try #require(CGImageDestinationFinalize(destination))

    let fixtureSource = try #require(CGImageSourceCreateWithData(fixture as Data as CFData, nil))
    let fixtureProperties = try #require(CGImageSourceCopyPropertiesAtIndex(fixtureSource, 0, nil) as? [String: Any])
    let fixtureExif = try #require(fixtureProperties[kCGImagePropertyExifDictionary as String] as? [String: Any])
    try #require(fixtureExif[kCGImagePropertyExifDateTimeOriginal as String] as? String == "2026:12:05 09:00:00")
    try #require(fixtureProperties[kCGImagePropertyGPSDictionary as String] != nil)

    let original = try #require(UIImage(data: fixture as Data))
    let bytes = try #require(PhotoDeckRenderer.exportJPEG(original))
    let source = try #require(CGImageSourceCreateWithData(bytes as CFData, nil))
    let properties = try #require(CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any])
    let exif = properties[kCGImagePropertyExifDictionary as String] as? [String: Any] ?? [:]
    // ImageIO can write these fields from the encoded pixels.
    let pixelExifKeys: Set<String> = [
      kCGImagePropertyExifColorSpace as String,
      kCGImagePropertyExifPixelXDimension as String,
      kCGImagePropertyExifPixelYDimension as String,
    ]
    #expect(Set(exif.keys).isSubset(of: pixelExifKeys))
    #expect(properties[kCGImagePropertyGPSDictionary as String] == nil)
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
    let restored = try storage.loadLedger(salt: "s")
    #expect(restored == ledger)
  }
}
