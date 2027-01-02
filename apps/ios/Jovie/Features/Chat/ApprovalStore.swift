import Foundation
import Observation
import JovieKit

/// One volatile answer, owned by the login's shell. No view lifetime, scene
/// transition or persistence callback can commit an answer.
@MainActor @Observable
final class ApprovalStore {
  typealias Background = (@escaping @MainActor () -> Void) -> (() -> Void)?
  private struct Pending {
    let yes: Bool
    let confirmed: Bool
    let due: Double
    let deadline: Date
  }

  nonisolated private static let origin = ContinuousClock.now
  private var client: PhoneApprovalClient?
  private var pending: Pending?
  private var timer: Task<Void, Never>?
  private var endBackground: (() -> Void)?
  private var generation = 0
  private var appeared = 0.0
  private let now: () -> Double
  private let automatic: Bool
  private let background: Background
  private(set) var item: PhoneEnvelope.Item?
  private(set) var statusNotice: String?
  private(set) var message: String?
  private(set) var confirming = false
  private(set) var needsRefresh = false
  private(set) var dispatching = false
  private(set) var refreshing = false
  private(set) var asking = false
  /// The answer that didn't reach Jovie, once Jovie confirms nothing happened.
  private(set) var failed: Bool?
  var waiting: Bool { pending != nil }
  var deadline: Date? { pending?.deadline }
  var approving: Bool { pending?.yes == true }

  init(now: @escaping () -> Double = {
         let elapsed = ApprovalStore.origin.duration(to: .now).components
         return Double(elapsed.seconds) + Double(elapsed.attoseconds) / 1e18
       },
       automatic: Bool = true, background: @escaping Background) {
    self.now = now
    self.automatic = automatic
    self.background = background
  }

  func connect(_ transport: PhoneApprovalClient) async {
    disconnect()
    client = transport
    await refresh()
  }

  func disconnect() {
    generation += 1
    timer?.cancel()
    timer = nil
    endLease()
    statusNotice = nil
    client = nil
    pending = nil
    dispatching = false
    refreshing = false
    show(nil)
  }

  private func show(_ next: PhoneEnvelope.Item?, message: String? = nil) {
    item = next
    self.message = message
    appeared = now()
    confirming = false
    needsRefresh = false
    asking = false
    failed = nil
  }

  func refresh(held: (id: String, reason: String?)? = nil) async {
    guard let client, !refreshing, !waiting, !dispatching, !confirming, !asking else { return }
    let session = generation
    refreshing = true
    defer { if session == generation { refreshing = false } }
    do {
      let items = try await client.load()
      guard session == generation else { return }
      if let unresolved = items.first(where: {
        $0.id == self.item?.id && !$0.offers(true) && !$0.offers(false)
      }) {
        statusNotice = unresolved.recommendation
      }
      if let held, let updated = items.first(where: {
        $0.id == held.id && ($0.offers(true) || $0.offers(false))
      }) {
        show(updated, message: held.reason)
      } else {
        show(items.first { $0.offers(true) || $0.offers(false) })
      }
    } catch {
      guard session == generation else { return }
      needsRefresh = true
      message = held?.reason ?? "Couldn't check approvals. Refresh to see the latest."
    }
  }

  var canInteract: Bool { ready }

  func presented() {
    if !waiting { appeared = now() }
  }

  func suggestTap() {
    if ready { message = "Tap the button to decide." }
  }

  private var ready: Bool {
    item != nil && now() - appeared >= 0.5 && !waiting && !refreshing &&
      !confirming && !asking && !needsRefresh && failed == nil
  }

  /// Goes through the same four seconds and Undo as the first try.
  func retry() {
    guard let failed, let item, item.offers(failed), !item.needsConfirmation else { return }
    self.failed = nil
    begin(failed, confirmed: false)
  }

  func dismissFailure() {
    failed = nil
    appeared = now()
  }

  func dismissNotice() { statusNotice = nil }

  func ask() {
    if ready || needsRefresh { asking = true }
  }

  func finishAsking() {
    if asking { asking = false; appeared = now() }
  }

  func swipe(_ x: Double, y: Double = 0, start: Double = 20) {
    guard ready, start >= 20, abs(x) > abs(y) * 1.35, let item else { return }
    guard item.canSwipe else {
      suggestTap()
      return
    }
    if abs(x) >= 104 { choose(x > 0) }
  }

  func choose(_ yes: Bool) {
    guard ready, let item, item.offers(yes) else { return }
    if yes && item.needsConfirmation {
      confirming = true
      return
    }
    begin(yes, confirmed: false)
  }

  func cancelConfirmation() { confirming = false }

  func confirmSend() {
    guard confirming, item?.offers(true) == true, item?.needsConfirmation == true else { return }
    confirming = false
    begin(true, confirmed: true)
  }

  private func begin(_ yes: Bool, confirmed: Bool) {
    pending = Pending(yes: yes, confirmed: confirmed, due: now() + 4,
                      deadline: Date.now.addingTimeInterval(4))
    message = nil
    guard automatic else { return }
    timer = Task { [weak self] in
      while let remaining = self?.remaining, remaining > 0 {
        do { try await Task.sleep(for: .seconds(remaining)) } catch { return }
      }
      guard !Task.isCancelled else { return }
      await self?.flushIfDue()
    }
  }

  private var remaining: Double? { pending.map { $0.due - now() } }

  func undo() {
    guard let pending, !dispatching, now() < pending.due else { return }
    restore()
  }

  private func restore() {
    timer?.cancel()
    timer = nil
    pending = nil
    endLease()
    show(item)
  }

  func enterBackground() {
    guard waiting, endBackground == nil else { return }
    endBackground = background { [weak self] in
      guard let self else { return }
      if dispatching { endLease() } else { restore() }
    }
    if endBackground == nil && !dispatching { restore() }
  }

  private func endLease() {
    let finish = endBackground
    endBackground = nil
    finish?()
  }

  func flushIfDue() async {
    guard let pending, now() >= pending.due, !dispatching, let client, let item else { return }
    let session = generation
    dispatching = true
    defer {
      if session == generation {
        timer = nil
        endLease()
      }
    }
    let result = try? await client.answer(item, yes: pending.yes, confirmed: pending.confirmed)
    guard session == generation else { return }
    self.pending = nil
    dispatching = false
    switch result {
    case .accepted(let items):
      if let final = items.first(where: { $0.id == item.id && !$0.offers(true) && !$0.offers(false) }) {
        statusNotice = final.recommendation
      }
      show(items.first { $0.offers(true) || $0.offers(false) })
    case .held(let reason):
      // The source can update the item (including its revision) while holding it.
      show(item, message: reason)
      await refresh(held: (item.id, reason))
    case .changed:
      show(nil)
      await refresh()
    case nil where pending.confirmed:
      // The send may have started. Only a new observation can restore actions.
      needsRefresh = true
      message = "Checking whether sending started…"
      await refresh()
    case nil:
      // The answer may have arrived even though the reply didn't, so only say
      // nothing went out once Jovie still lists this approval as open.
      await refresh(held: (item.id, nil))
      guard session == generation, !needsRefresh, let open = self.item, open.id == item.id,
            open.revision == item.revision else { return }
      failed = pending.yes
    }
  }
}
