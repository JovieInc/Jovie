import Foundation
import Testing
@testable import Jovie

private let locale = Locale(identifier: "en_US")
private let pacific: Calendar = {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "America/Los_Angeles")!
  return calendar
}()

private func moment(_ value: String) -> Date { ISO8601DateFormatter().date(from: value)! }

private func plan(
  remaining: Int? = 4, limit: Int = 15, verified: Bool = true, paid: Bool = false,
  cardFailed: Bool = false, resetAt: String? = "2027-01-05T17:00:00.000Z",
  next: (word: String, at: String)? = nil, cents: Int = 2000
) throws -> MobilePlan {
  func text(_ value: String?) -> Any { value ?? NSNull() }
  var body: [String: Any] = [
    "contract": "jovie.plan/v1", "verified": verified, "plan": "free", "name": paid ? "Jovie Pro" : "Free",
    "paid": paid, "messages": NSNull(), "cardFailed": cardFailed, "nextDate": NSNull(), "offer": NSNull()
  ]
  if let next { body["nextDate"] = ["word": next.word, "at": next.at] }
  if let remaining {
    let messages: [String: Any] = [
      "limit": limit, "remaining": remaining, "nearLimit": remaining > 0 && remaining <= 3, "resetAt": text(resetAt)
    ]
    body["messages"] = messages
  }
  if verified && !paid {
    let offer: [String: Any] = [
      "name": "Jovie Pro", "amountCents": cents, "currency": "usd", "cadence": "a month", "messages": 70,
      "adds": [["label": "Messages to Jovie", "value": "70 a week"]]
    ]
    body["offer"] = offer
  }
  return try JSONDecoder().decode(MobilePlan.self, from: JSONSerialization.data(withJSONObject: body))
}

struct MobilePlanTests {
  private let now = moment("2027-01-01T20:00:00Z")

  private func notice(_ plan: MobilePlan, sellsHere: Bool = true, cardSeen: Bool = false) -> JovieBarNotice? {
    plan.notice(cardSeen: cardSeen, sellsHere: sellsHere, now: now, calendar: pacific, locale: locale)
  }

  @Test func sayNothingWhileMessagesAreLeft() throws {
    let plenty = try plan()
    let three = try plan(remaining: 3)
    let one = try plan(remaining: 1)
    #expect(notice(plenty) == nil && plenty.fewLeft == nil)
    #expect(three.fewLeft == "3 messages left this week")
    #expect(one.fewLeft == "1 message left this week")
  }

  @Test func priceShowsOnlyWhereAppleAllowsIt() throws {
    let out = try plan(remaining: 0)
    #expect(notice(out)?.fact == "Pro gives you 70, $20 a month")
    #expect(notice(out)?.pill == "Get Pro")
    let abroad = notice(out, sellsHere: false)
    #expect(abroad?.fact == "You have more on Tuesday")
    #expect(abroad?.pill == nil)
    let earlier = try plan(remaining: 0, cents: 1550)
    #expect(notice(earlier)?.fact == "Pro gives you 70, $15.50 a month")
  }

  @Test func paidPlansWaitForTheirReset() throws {
    let out = try plan(remaining: 0, limit: 70, paid: true)
    #expect(notice(out)?.title == "That’s your 70 this week")
    #expect(notice(out)?.fact == "You have more on Tuesday")
    let today = try plan(remaining: 0, limit: 70, paid: true, resetAt: "2027-01-02T01:00:00.000Z")
    #expect(notice(today)?.fact.hasPrefix("You have more at 5:00") == true)
  }

  @Test func failedCardComesFirstAndNeverTrapsTheAskBox() throws {
    let failed = try plan(remaining: 0, cardFailed: true)
    #expect(notice(failed)?.title == "Your card didn’t go through")
    #expect(notice(failed)?.opens == true)
    #expect(notice(failed, cardSeen: true)?.title == "That’s your 15 this week")
    let messagesLeft = try plan(cardFailed: true)
    #expect(notice(messagesLeft, cardSeen: true) == nil)
  }

  @Test func neverCallsAPayerFreeWhileBillingIsDown() throws {
    let unknown = try plan(remaining: nil, verified: false)
    let out = try plan(remaining: 0, verified: false)
    let left = try plan(remaining: 2, verified: false)
    #expect(notice(unknown)?.title == "Couldn’t check your plan")
    #expect(notice(out)?.title == "Couldn’t check your plan")
    #expect(notice(left) == nil)
  }

  @Test func renewalAndEnd() throws {
    let january = "2027-01-12T20:00:00.000Z"
    let renews = try plan(paid: true, next: ("Renews", january))
    let ends = try plan(paid: true, next: ("Ends", january))
    let free = try plan()
    #expect(renews.dateLine(calendar: pacific, locale: locale) == "Renews January 12")
    #expect(ends.dateLine(calendar: pacific, locale: locale) == "Ends January 12")
    #expect(free.dateLine() == nil)
  }

  @MainActor @Test func storeKeepsTheLastAnswerAndClearsOnSignOut() async throws {
    let out = try plan(remaining: 0)
    let reads = Reads([out, nil])
    let store = PlanStore(storefront: { "USA" })
    await store.connect { try await reads.next() }
    #expect(store.plan?.block() == .outOfMessages && store.sellsHere && !store.didFail)
    await store.refresh()
    #expect(store.plan?.block() == .outOfMessages && !store.didFail)
    store.disconnect()
    #expect(store.plan == nil && !store.sellsHere)
    let empty = Reads([nil])
    await store.connect { try await empty.next() }
    #expect(store.plan == nil && store.didFail)
  }

  @MainActor @Test func otherStorefrontsNeverSell() async throws {
    let answer = try plan(remaining: 0)
    for country in ["GBR", nil] as [String?] {
      let store = PlanStore(storefront: { country })
      await store.connect { answer }
      #expect(!store.sellsHere)
    }
  }
}

private actor Reads {
  private var answers: [MobilePlan?]
  init(_ answers: [MobilePlan?]) { self.answers = answers }
  func next() throws -> MobilePlan {
    guard let answer = answers.removeFirst() else { throw URLError(.timedOut) }
    return answer
  }
}
