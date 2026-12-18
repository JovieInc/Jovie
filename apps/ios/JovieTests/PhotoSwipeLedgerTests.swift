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
    summary.found = 61_204
    summary.recent = 212
    summary.walked = 160
    summary.screenshots = 5
    summary.alreadySwiped = 3
    summary.checked = 32
    summary.documents = 1
    summary.duplicates = 2
    summary.weak = 4
    summary.picked = 15
    #expect(summary.sourceLine
      == "From Apple Photos on this iPhone: \(61_204.formatted()) photos, 212 in the last 30 days")
    #expect(summary.countLine == "Scored the newest 32 photos you haven't swiped, picked 15")
    #expect(summary.skippedLine
      == "Skipped 5 screenshots, 3 already swiped, 1 document or receipt, 2 near-duplicates and 4 weak shots.")
    #expect(summary.stageCounts["found"] == 61_204)
    #expect(summary.stageCounts["picked"] == 15)

    let clean = PhotoDeckSummary(since: since, until: until)
    #expect(clean.skippedLine == nil)
  }

  /// Build 8763 showed "0 photos" once today's deck was swiped, and only
  /// ever looked at the last 30 days of a 60k-photo library.
  @Test func selectionReachesPastRecentPhotosInALargeLibrary() {
    let libraryCount = 61_204
    // Every 10th photo is a screenshot; the newest 30,000 are already swiped.
    let swiped = 30_000
    let result = PhotoDeckSelection.select(
      count: libraryCount,
      maxScored: PhotoDeckRenderer.maxScored,
      isScreenshot: { $0 % 10 == 9 },
      isDecided: { $0 < swiped }
    )
    #expect(result.indices.count == PhotoDeckRenderer.maxScored)
    #expect(result.indices.allSatisfy { $0 >= swiped && $0 % 10 != 9 })
    #expect(result.indices == result.indices.sorted())
    #expect(result.screenshots + result.alreadySwiped + result.indices.count == result.walked)
    #expect(result.walked < libraryCount)
  }

  @Test func selectionStartsWithTheNewestPhotos() {
    let result = PhotoDeckSelection.select(
      count: 61_204,
      maxScored: PhotoDeckRenderer.maxScored,
      isScreenshot: { _ in false },
      isDecided: { _ in false }
    )
    #expect(result.indices == Array(0..<PhotoDeckRenderer.maxScored))
    #expect(result.walked == PhotoDeckRenderer.maxScored)
  }

  @Test func selectionEndsWhenEveryPhotoIsSwiped() {
    let result = PhotoDeckSelection.select(
      count: 500,
      maxScored: PhotoDeckRenderer.maxScored,
      isScreenshot: { _ in false },
      isDecided: { _ in true }
    )
    #expect(result.indices.isEmpty)
    #expect(result.walked == 500)
    #expect(result.alreadySwiped == 500)
  }

  @Test func emptyDeckSaysWhy() throws {
    let until = Date(timeIntervalSince1970: 1_800_000_000)
    var summary = PhotoDeckSummary(since: until.addingTimeInterval(-30 * 86_400), until: until)
    summary.found = 61_204

    summary.dailyLimitReached = true
    #expect(summary.countLine == "You've swiped today's \(PhotoDeckRenderer.deckSize). The next deck is ready tomorrow")
    #expect(!summary.isUnexplainedEmpty)

    summary.dailyLimitReached = false
    summary.walked = 61_204
    #expect(summary.countLine == "You've swiped every photo Jovie can see")
    #expect(!summary.isUnexplainedEmpty)

    summary.walked = 120
    summary.checked = 0
    summary.unreadable = 120
    #expect(summary.isUnexplainedEmpty)

    var none = PhotoDeckSummary(since: summary.since, until: until)
    none.found = 0
    #expect(none.countLine == "Jovie can't see any photos yet")
  }

  @Test func limitedAccessSaysTheLibraryIsPartial() {
    let until = Date(timeIntervalSince1970: 1_800_000_000)
    var summary = PhotoDeckSummary(since: until.addingTimeInterval(-30 * 86_400), until: until)
    summary.found = 24
    summary.recent = 3
    summary.limitedAccess = true
    #expect(summary.sourceLine
      == "From the 24 photos you've shared with Jovie, 3 in the last 30 days. Allow full access to use your whole library")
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
