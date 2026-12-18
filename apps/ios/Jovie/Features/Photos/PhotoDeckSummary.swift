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

/// Where today's deck came from and what the cull dropped on the way.
struct PhotoDeckSummary: Equatable, Sendable {
  var since: Date
  var until: Date
  /// Photos in Apple Photos inside the lookback window.
  var found = 0
  var screenshots = 0
  var alreadySwiped = 0
  /// Photos Vision actually scored.
  var checked = 0
  var unreadable = 0
  var documents = 0
  var weak = 0
  var duplicates = 0
  var picked = 0

  /// "From Apple Photos on this iPhone, Nov 17 to Dec 17"
  var sourceLine: String {
    let range = "\(since.formatted(.dateTime.month(.abbreviated).day())) to \(until.formatted(.dateTime.month(.abbreviated).day()))"
    return "From Apple Photos on this iPhone, \(range)"
  }

  /// "Scored 87 photos, picked 15" or, past the cap,
  /// "Scored the newest 120 of 340 photos, picked 15".
  var countLine: String {
    let eligible = found - screenshots - alreadySwiped
    let scored = eligible > checked + unreadable
      ? "Scored the newest \(checked) of \(eligible) photos"
      : "Scored \(checked) \(checked == 1 ? "photo" : "photos")"
    return "\(scored), picked \(picked)"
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
