import Foundation
import Network
import Observation

/// Whether this iPhone has a connection at all. A server that fails while the
/// phone is online is not "offline", so screens must not say so.
@MainActor
@Observable
final class Connectivity {
  static let shared = Connectivity(isLive: LaunchMode.current().usesLiveAuth)

  private(set) var isOffline: Bool
  @ObservationIgnored private let monitor: NWPathMonitor?
  @ObservationIgnored private var pending: Task<Void, Never>?

  init(isLive: Bool) {
    isOffline = LaunchFixtures.isOffline
    monitor = isLive ? NWPathMonitor() : nil
    monitor?.pathUpdateHandler = { [weak self] path in
      let connected = path.status == .satisfied
      Task { @MainActor [weak self] in self?.update(connected: connected) }
    }
    monitor?.start(queue: DispatchQueue(label: "ie.jov.Jovie.connectivity"))
  }

  /// Coming back shows at once. A drop has to last, so a lift or a change of
  /// Wi-Fi doesn't flash the bar.
  func update(connected: Bool, grace: Duration = .seconds(2)) {
    pending?.cancel()
    pending = nil
    guard !connected else {
      isOffline = false
      return
    }
    guard !isOffline else { return }
    pending = Task { [weak self] in
      do { try await Task.sleep(for: grace) } catch { return }
      self?.isOffline = true
    }
  }
}

/// Says when saved content is from: "9:12 AM", "yesterday" or "December 3".
enum SavedContentAge {
  static func fact(
    _ subject: String, from date: Date?, now: Date = .now, calendar: Calendar = .current,
    locale: Locale = .current
  ) -> String {
    guard let date else { return "Check your connection" }
    let when: String
    if calendar.isDate(date, inSameDayAs: now) {
      when = date.formatted(style(calendar, locale).hour().minute())
    } else if let yesterday = calendar.date(byAdding: .day, value: -1, to: now),
              calendar.isDate(date, inSameDayAs: yesterday) {
      when = "yesterday"
    } else {
      when = date.formatted(style(calendar, locale).month(.wide).day())
    }
    return "\(subject) from \(when)"
  }

  private static func style(_ calendar: Calendar, _ locale: Locale) -> Date.FormatStyle {
    Date.FormatStyle(locale: locale, calendar: calendar, timeZone: calendar.timeZone)
  }
}
