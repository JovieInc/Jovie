import Foundation

/// What Vision measured for one photo. Shown on the card so the cull is
/// visible: every photo in the deck was scored, and this is why it made it.
struct PhotoScore: Equatable, Sendable {
  /// Vision aesthetics `overallScore`, -1...1.
  let aesthetics: Double
  /// Best face capture quality, 0...1; nil when Vision found no face.
  let faceQuality: Double?

  var total: Double {
    PhotoDeckRenderer.rank(aesthetics: aesthetics, faceQuality: faceQuality ?? 0)
  }

  /// Aesthetics on a 0...100 scale, so the card reads like a grade.
  var qualityPoints: Int {
    Int((min(1, max(-1, aesthetics)) + 1) * 50)
  }

  var facePoints: Int? {
    faceQuality.map { Int(min(1, max(0, $0)) * 100) }
  }
}

/// Which photos to score, walking the whole library newest first. Pure so
/// it can be tested against a library the size of a real iPhone's.
enum PhotoDeckSelection {
  struct Result: Equatable {
    /// Library positions to score, newest first.
    var indices: [Int] = []
    var screenshots = 0
    var alreadySwiped = 0
    /// How far into the library the walk went before it had enough.
    var walked = 0
  }

  static func select(
    count: Int,
    maxScored: Int,
    isScreenshot: (Int) -> Bool,
    isDecided: (Int) -> Bool
  ) -> Result {
    var result = Result()
    guard maxScored > 0 else { return result }
    for index in 0..<count {
      result.walked = index + 1
      if isScreenshot(index) {
        result.screenshots += 1
      } else if isDecided(index) {
        result.alreadySwiped += 1
      } else {
        result.indices.append(index)
        if result.indices.count >= maxScored { break }
      }
    }
    return result
  }
}

/// Where today's deck came from and what the cull dropped on the way.
struct PhotoDeckSummary: Equatable, Sendable {
  /// Start of the window the header calls recent.
  var since: Date
  var until: Date
  /// Photos in Apple Photos that Jovie can see, the whole library.
  var found = 0
  /// Of those, photos taken since `since`.
  var recent = 0
  /// How far into the library, newest first, this deck looked.
  var walked = 0
  /// Today's deck was already swiped, so nothing was scored.
  var dailyLimitReached = false
  /// Photos access is limited to the photos the person picked.
  var limitedAccess = false
  var screenshots = 0
  var alreadySwiped = 0
  /// Photos Vision actually scored.
  var checked = 0
  var unreadable = 0
  var documents = 0
  var weak = 0
  var duplicates = 0
  var picked = 0

  /// "From Apple Photos on this iPhone: 61,204 photos, 212 in the last 30 days"
  var sourceLine: String {
    let total = "\(found.formatted()) \(found == 1 ? "photo" : "photos")"
    let recentPart = "\(recent.formatted()) in the last \(PhotoDeckRenderer.lookbackDays) days"
    if limitedAccess {
      return "From the \(total) you've shared with Jovie, \(recentPart). Allow full access to use your whole library"
    }
    return "From Apple Photos on this iPhone: \(total), \(recentPart)"
  }

  /// Every stage's count, for crash and error reporting. Counts only.
  var stageCounts: [String: Int] {
    [
      "found": found, "recent": recent, "walked": walked,
      "screenshots": screenshots, "already_swiped": alreadySwiped,
      "checked": checked, "unreadable": unreadable, "documents": documents,
      "weak": weak, "duplicates": duplicates, "picked": picked,
    ]
  }

  /// An empty deck nothing explains: photos are visible, today's deck is
  /// still open and the library wasn't walked to its end.
  var isUnexplainedEmpty: Bool {
    picked == 0 && found > 0 && !dailyLimitReached && walked < found
  }

  /// "Scored the newest 120 photos you haven't swiped, picked 15".
  var countLine: String {
    if dailyLimitReached {
      return "You've swiped today's \(PhotoDeckRenderer.deckSize). The next deck is ready tomorrow"
    }
    if found == 0 { return "Jovie can't see any photos yet" }
    if checked + unreadable == 0, walked >= found {
      return "You've swiped every photo Jovie can see"
    }
    let photos = checked == 1 ? "photo" : "photos"
    return "Scored the newest \(checked.formatted()) \(photos) you haven't swiped, picked \(picked)"
  }

  /// "Skipped 12 screenshots, 6 documents, 9 near-duplicates and 4 weak shots."
  /// Nil when nothing was skipped.
  var skippedLine: String? {
    let parts = [
      Self.count(screenshots, "screenshot", "screenshots"),
      Self.count(alreadySwiped, "already swiped", "already swiped"),
      Self.count(documents, "document or receipt", "documents and receipts"),
      Self.count(duplicates, "near-duplicate", "near-duplicates"),
      Self.count(weak, "weak shot", "weak shots"),
      Self.count(unreadable, "unreadable", "unreadable"),
    ].compactMap { $0 }
    guard let last = parts.last else { return nil }
    let list = parts.count == 1 ? last : parts.dropLast().joined(separator: ", ") + " and " + last
    return "Skipped \(list)."
  }

  private static func count(_ value: Int, _ one: String, _ many: String) -> String? {
    guard value > 0 else { return nil }
    return "\(value) \(value == 1 ? one : many)"
  }
}

/// The per-photo reason under the card.
enum PhotoReason {
  /// "Ranked 3 of 87 · Quality 81 · Face 74"
  static func scoreLine(_ score: PhotoScore, rank: Int, of checked: Int) -> String {
    var parts = ["Ranked \(rank) of \(checked)", "Quality \(score.qualityPoints)"]
    parts.append(score.facePoints.map { "Face \($0)" } ?? "No face")
    return parts.joined(separator: " · ")
  }

  /// "Auto-enhance: vibrance, contrast" or "No edits needed".
  static func editLine(_ filters: [String]) -> String {
    let names = filters.map(filterName)
    guard !names.isEmpty else { return "No edits needed" }
    return "Auto-enhance: " + names.joined(separator: ", ")
  }

  static func filterName(_ filter: String) -> String {
    switch filter {
    case "CIFaceBalance": return "skin tone"
    case "CIVibrance": return "vibrance"
    case "CIToneCurve": return "contrast"
    case "CIHighlightShadowAdjust": return "highlights and shadows"
    case "CIRedEyeCorrection": return "red-eye"
    default:
      let trimmed = filter.hasPrefix("CI") ? String(filter.dropFirst(2)) : filter
      return trimmed.lowercased()
    }
  }
}
