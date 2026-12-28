import Foundation

struct MobileAudienceHighlightsStatTile: Codable, Equatable, Sendable, Identifiable {
  let label: String
  let value: Int
  let hint: String?

  var id: String { label }
}

struct MobileAudienceHighlightsResponse: Codable, Equatable, Sendable {
  let rangeLabel: String
  let heroLabel: String
  let heroValue: Int
  let heroDeltaLabel: String?
  let statTiles: [MobileAudienceHighlightsStatTile]
  let chatPrompt: String

  var profileViewsByDay: [Int]? = nil

  var chartValues: [Int]? {
    guard let days = profileViewsByDay, days.count == 7 else { return nil }
    var remaining = heroValue
    for count in days {
      guard count >= 0, count <= remaining else { return nil }
      remaining -= count
    }
    return remaining == 0 ? days : nil
  }

  // Cached older payloads compared against an estimated week.
  var signedChange: String? {
    guard chartValues != nil, let label = heroDeltaLabel,
          let percent = label.split(separator: " ").first,
          percent.wholeMatch(of: /[+-][0-9]+%/) != nil else { return nil }
    return String(percent)
  }

  var displayTiles: [MobileAudienceHighlightsStatTile] {
    let order = ["Unique fans", "Link clicks", "Subscribed fans", "Listen clicks"]
    return statTiles.sorted {
      (order.firstIndex(of: $0.label) ?? order.count) < (order.firstIndex(of: $1.label) ?? order.count)
    }
  }
}

enum AudienceHighlightsLoadState: Equatable {
  case idle
  case loading
  case loaded(MobileAudienceHighlightsResponse)
  case error(String)
}

func audienceHighlightsShouldShowLoading(current: AudienceHighlightsLoadState) -> Bool {
  if case .loaded = current {
    return false
  }
  return true
}
