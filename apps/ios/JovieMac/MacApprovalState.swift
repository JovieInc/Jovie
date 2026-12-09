import Foundation
import Observation

struct MacApprovalPreviewCard: Identifiable, Equatable {
  let id: String
  let question: String
  let recommendation: String
  let evidenceRevision: String?
  let evidencePath: String?
  let revision: String?
  let availableDecisions: [MacApprovalDecision]

  init(
    id: String, question: String, recommendation: String, evidenceRevision: String?,
    evidencePath: String? = nil, revision: String? = nil,
    availableDecisions: [MacApprovalDecision] = []
  ) {
    self.id = id
    self.question = question
    self.recommendation = recommendation
    self.evidenceRevision = evidenceRevision
    self.evidencePath = evidencePath
    self.revision = revision
    self.availableDecisions = availableDecisions
  }
}

enum MacApprovalDecision: String, Codable, Sendable {
  case approve, reject
}

struct MacApprovalDecisionRequest: Sendable {
  let workspace: MobileWorkspaceMode
  let cardID: String
  let revision: String
  let decision: MacApprovalDecision
  let sequence: Int
}

typealias MacApprovalSubmitDecision =
  @MainActor (MacApprovalDecisionRequest) async throws -> MacApprovalPreviewObservation

struct MacApprovalAccessDenied: Error {}

enum MacApprovalDecisionError: Error {
  case changed, unsupported
}

struct MacApprovalPreviewObservation: Equatable {
  let workspace: MobileWorkspaceMode
  let sequence: Int
  let pending: [MacApprovalPreviewCard]
}

/// One in-memory presentation of the active workspace's approval observations.
/// The reader supplies ordering independently of the response's wire format.
@MainActor
@Observable
final class MacApprovalPreviewState {
  enum Status: Equatable {
    case loading, current, refreshing, stale, unavailable, restricted
  }

  let workspace: MobileWorkspaceMode
  private(set) var observation: MacApprovalPreviewObservation?
  private(set) var selectedID: String?
  private(set) var status: Status = .loading
  private(set) var decisionError: String?
  private var decisionTask: Task<Void, Never>?
  @ObservationIgnored private var lastSuccess: ContinuousClock.Instant?
  @ObservationIgnored private var refreshTask: Task<Void, Never>?

  var cards: [MacApprovalPreviewCard] { observation?.pending ?? [] }
  var pendingCount: Int? { observation?.pending.count }
  var selectedIndex: Int? { cards.firstIndex { $0.id == selectedID } }
  var selected: MacApprovalPreviewCard? { selectedIndex.map { cards[$0] } }
  var isDeciding: Bool { decisionTask != nil }
  var canMovePrevious: Bool { !isDeciding && (selectedIndex.map { $0 > 0 } ?? false) }
  var canMoveNext: Bool { !isDeciding && (selectedIndex.map { $0 + 1 < cards.count } ?? false) }

  init(workspace: MobileWorkspaceMode) {
    self.workspace = workspace
  }

  func beginRefresh() {
    guard status != .restricted else { return }
    status = observation == nil ? .loading : .refreshing
  }

  func failRefresh() {
    guard status != .restricted else { return }
    status = observation == nil ? .unavailable : .stale
  }

  private func removeRestrictedApprovals() {
    observation = nil
    selectedID = nil
    lastSuccess = nil
    decisionError = nil
    status = .restricted
  }

  @discardableResult
  func refresh(
    using read: @escaping @MainActor (MobileWorkspaceMode) async throws -> MacApprovalPreviewObservation
  ) -> Task<Void, Never> {
    if let decisionTask { return decisionTask }
    if let refreshTask { return refreshTask }
    let startingSequence = observation?.sequence
    beginRefresh()
    let task = Task { [weak self, workspace] in
      let result: Result<MacApprovalPreviewObservation, Error>
      do { result = .success(try await read(workspace)) }
      catch { result = .failure(error) }

      guard let self, !Task.isCancelled else { return }
      refreshTask = nil
      switch result {
      case .success(let next):
        if receive(next) { return }
      case .failure(is MacApprovalAccessDenied):
        removeRestrictedApprovals()
        return
      case .failure:
        break
      }
      if observation?.sequence == startingSequence { failRefresh() }
    }
    refreshTask = task
    return task
  }

  func cancelRefresh() {
    guard let refreshTask else { return }
    refreshTask.cancel()
    self.refreshTask = nil
    if status == .refreshing || status == .loading { failRefresh() }
  }

  @discardableResult
  func receive(_ next: MacApprovalPreviewObservation) -> Bool {
    guard next.workspace == workspace,
          Set(next.pending.map(\.id)).count == next.pending.count else { return false }
    if let observation {
      guard next.sequence > observation.sequence || next == observation else { return false }
    }
    let oldIndex = selectedIndex ?? 0
    observation = next
    status = .current
    decisionError = nil
    lastSuccess = .now
    if selectedIndex == nil {
      selectedID = cards.isEmpty ? nil : cards[min(oldIndex, cards.count - 1)].id
    }
    return true
  }

  func needsForegroundRefresh(now: ContinuousClock.Instant = .now) -> Bool {
    guard !isDeciding, status != .restricted else { return false }
    guard status == .current, let lastSuccess else { return true }
    return lastSuccess.duration(to: now) >= .seconds(30)
  }

  @discardableResult
  func decide(
    _ decision: MacApprovalDecision, for card: MacApprovalPreviewCard,
    using submit: @escaping MacApprovalSubmitDecision
  ) -> Task<Void, Never>? {
    guard workspace == .ovie, !isDeciding, status == .current, selected == card,
          card.availableDecisions.contains(decision), let revision = card.revision,
          let current = observation else { return nil }
    decisionError = nil
    let request = MacApprovalDecisionRequest(
      workspace: workspace, cardID: card.id, revision: revision,
      decision: decision, sequence: current.sequence + 1
    )
    let task = Task { [weak self] in
      let result: Result<MacApprovalPreviewObservation, Error>
      do { result = .success(try await submit(request)) }
      catch { result = .failure(error) }
      guard let self, !Task.isCancelled else { return }
      decisionTask = nil
      switch result {
      case let .success(next):
        guard next.sequence == request.sequence,
              !next.pending.contains(where: { $0.id == request.cardID }),
              receive(next) else {
          decisionError = "Couldn’t verify the decision. Refresh approvals to check."
          failRefresh()
          return
        }
      case .failure(is MacApprovalAccessDenied):
        removeRestrictedApprovals()
      case .failure(let error as MacApprovalDecisionError):
        switch error {
        case .changed:
          decisionError = "This approval changed. Refresh to see the latest version."
        case .unsupported:
          decisionError = "This approval can no longer be decided here. Refresh approvals."
        }
        failRefresh()
      case .failure:
        decisionError = "Couldn’t confirm the decision. Try again."
      }
    }
    decisionTask = task
    return task
  }

  func cancelDecision() {
    guard let decisionTask else { return }
    decisionTask.cancel()
    self.decisionTask = nil
    failRefresh()
  }

  func select(_ id: String) {
    guard !isDeciding, cards.contains(where: { $0.id == id }) else { return }
    selectedID = id
  }

  func move(by offset: Int) {
    guard !isDeciding, let selectedIndex, cards.indices.contains(selectedIndex + offset)
    else { return }
    selectedID = cards[selectedIndex + offset].id
  }
}
