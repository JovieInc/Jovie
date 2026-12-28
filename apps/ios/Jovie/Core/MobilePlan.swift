import Foundation
import Observation
import StoreKit

/// What plan someone is on and how many messages are left this week, as the web
/// counts them. The app never works a price or a limit out for itself.
struct MobilePlan: Decodable, Equatable, Sendable {
  struct Messages: Decodable, Equatable, Sendable {
    let limit: Int
    let remaining: Int
    let nearLimit: Bool
    let resetAt: String?
  }

  struct Addition: Decodable, Equatable, Hashable, Sendable {
    let label: String
    let value: String
  }

  /// The next date that matters, with the web's own word in front of it.
  struct NextDate: Decodable, Equatable, Sendable {
    let word: String
    let at: String
  }

  struct Offer: Decodable, Equatable, Sendable {
    let name: String
    let amountCents: Int
    let currency: String
    /// Follows the amount, in the web's words.
    let cadence: String
    let messages: Int
    let adds: [Addition]

    func price(locale: Locale = .current) -> String {
      let amount = Decimal(amountCents) / 100
      let digits = amountCents.isMultiple(of: 100) ? 0 : 2
      return amount.formatted(
        .currency(code: currency.uppercased()).precision(.fractionLength(digits)).locale(locale)
      ) + " " + cadence
    }
  }

  let contract: String
  let verified: Bool
  let name: String
  let paid: Bool
  let messages: Messages?
  let cardFailed: Bool
  let nextDate: NextDate?
  let offer: Offer?

  /// What stands in the way of the next message, one thing at a time and in the
  /// web's own order: a failed card, then the plan check, then the limit.
  enum Block: Equatable {
    case cardFailed
    case unchecked
    case outOfMessages
  }

  func block(cardSeen: Bool = false) -> Block? {
    if cardFailed && !cardSeen { return .cardFailed }
    guard let messages else { return .unchecked }
    guard messages.remaining <= 0 else { return nil }
    return verified ? .outOfMessages : .unchecked
  }

  /// `sellsHere` is true only on the US App Store, the one place Apple lets an
  /// app show a price that is paid on the web.
  func notice(
    cardSeen: Bool = false, sellsHere: Bool, now: Date = .now, calendar: Calendar = .current,
    locale: Locale = .current
  ) -> JovieBarNotice? {
    switch block(cardSeen: cardSeen) {
    case nil: return nil
    case .cardFailed:
      return .init(title: "Your card didn’t go through", fact: "Pro is off until it does",
                   pill: "Update", opens: true)
    case .unchecked:
      return .init(title: "Couldn’t check your plan", fact: "Sending waits until we can",
                   pill: "Try again")
    case .outOfMessages:
      let title = "That’s your \(messages?.limit ?? 0) this week"
      if sellsHere, let offer {
        return .init(title: title, fact: "Pro gives you \(offer.messages), \(offer.price(locale: locale))",
                     pill: "Get Pro")
      }
      return .init(title: title, fact: reset(now: now, calendar: calendar, locale: locale))
    }
  }

  var fewLeft: String? {
    guard block(cardSeen: true) == nil, let messages, messages.nearLimit else { return nil }
    return "\(messages.remaining) \(messages.remaining == 1 ? "message" : "messages") left this week"
  }

  var weekly: String? {
    messages.map { "\($0.limit) messages a week, \($0.remaining) left" }
  }

  func dateLine(calendar: Calendar = .current, locale: Locale = .current) -> String? {
    guard let nextDate, let date = Self.date(nextDate.at) else { return nil }
    return nextDate.word + " " + date.formatted(Self.style(calendar, locale).month(.wide).day())
  }

  var resetDate: Date? { Self.date(messages?.resetAt) }

  private func reset(now: Date, calendar: Calendar, locale: Locale) -> String {
    guard let date = resetDate else { return "You get more next week" }
    let style = Self.style(calendar, locale)
    if calendar.isDate(date, inSameDayAs: now) {
      return "You have more at " + date.formatted(style.hour().minute())
    }
    return "You have more on " + date.formatted(style.weekday(.wide))
  }

  private static func style(_ calendar: Calendar, _ locale: Locale) -> Date.FormatStyle {
    Date.FormatStyle(locale: locale, calendar: calendar, timeZone: calendar.timeZone)
  }

  private static func date(_ value: String?) -> Date? {
    value.flatMap { try? Date($0, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }
  }
}

extension MobilePlan {
  static func reader(
    base: URL, send: @escaping @Sendable (URLRequest) async throws -> (Data, Int)
  ) -> PlanStore.Load {
    {
      var request = URLRequest(url: base.appending(path: "/api/mobile/v1/plan"))
      request.cachePolicy = .reloadIgnoringLocalCacheData
      request.setValue("application/json", forHTTPHeaderField: "Accept")
      let (data, status) = try await send(request)
      guard status == 200 else { throw URLError(.badServerResponse) }
      return try JSONDecoder().decode(MobilePlan.self, from: data)
    }
  }
}

/// One login's plan, owned by the signed-in shell. It only reads: every payment
/// happens on Jovie's own billing page, in the browser.
@MainActor
@Observable
final class PlanStore {
  typealias Load = @Sendable () async throws -> MobilePlan

  private(set) var plan: MobilePlan?
  private(set) var sellsHere = false
  private(set) var isChecking = false
  /// Nothing was ever read, so the Plan screen can say so.
  private(set) var didFail = false
  /// A tap on the failed card's words brings the ask box back for this launch.
  var cardSeen = false
  @ObservationIgnored private var load: Load?
  @ObservationIgnored private var storefront: () async -> String?
  @ObservationIgnored private var generation = 0
  @ObservationIgnored private var timer: Task<Void, Never>?

  init(storefront: @escaping () async -> String? = { await Storefront.current?.countryCode }) {
    self.storefront = storefront
  }

  func connect(_ load: @escaping Load) async {
    disconnect()
    self.load = load
    await refresh()
  }

  func disconnect() {
    generation += 1
    timer?.cancel()
    timer = nil
    load = nil
    plan = nil
    sellsHere = false
    isChecking = false
    didFail = false
    cardSeen = false
  }

  func refresh() async {
    guard let load else {
      didFail = plan == nil
      return
    }
    guard !isChecking else { return }
    let session = generation
    isChecking = true
    let country = await storefront()
    let next = try? await load()
    guard session == generation else { return }
    isChecking = false
    sellsHere = country == "USA"
    // One failed read keeps the last answer. The server still decides each send.
    if let next, next.contract == "jovie.plan/v1" {
      if !next.cardFailed { cardSeen = false }
      plan = next
    }
    didFail = plan == nil
    waitForReset()
  }

  /// More messages arrive by themselves, so the bar opens again by itself too.
  private func waitForReset() {
    timer?.cancel()
    timer = nil
    guard plan?.block(cardSeen: true) == .outOfMessages, let date = plan?.resetDate else { return }
    let wait = date.timeIntervalSinceNow + 1
    guard wait > 0 else { return }
    timer = Task { [weak self] in
      do { try await Task.sleep(for: .seconds(wait)) } catch { return }
      await self?.refresh()
    }
  }
}
