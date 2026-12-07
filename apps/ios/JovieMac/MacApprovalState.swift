import Foundation
import Observation

struct MacApprovalPreviewCard: Identifiable, Equatable {
  let id: String
  let question: String
  let recommendation: String
  let evidenceRevision: String?
  let evidencePath: String?

  init(
    id: String, question: String, recommendation: String, evidenceRevision: String?,
    evidencePath: String? = nil
  ) {
    self.id = id
    self.question = question
    self.recommendation = recommendation
    self.evidenceRevision = evidenceRevision
    self.evidencePath = evidencePath
  }
}

struct MacApprovalAccessDenied: Error {}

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
  @ObservationIgnored private var lastSuccess: ContinuousClock.Instant?
  @ObservationIgnored private var refreshTask: Task<Void, Never>?

  var cards: [MacApprovalPreviewCard] { observation?.pending ?? [] }
  var pendingCount: Int? { observation?.pending.count }
  var selectedIndex: Int? { cards.firstIndex { $0.id == selectedID } }
  var selected: MacApprovalPreviewCard? { selectedIndex.map { cards[$0] } }
  var canMovePrevious: Bool { selectedIndex.map { $0 > 0 } ?? false }
  var canMoveNext: Bool { selectedIndex.map { $0 + 1 < cards.count } ?? false }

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
    status = .restricted
  }

  @discardableResult
  func refresh(
    using read: @escaping @MainActor (MobileWorkspaceMode) async throws -> MacApprovalPreviewObservation
  ) -> Task<Void, Never> {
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
    lastSuccess = .now
    if selectedIndex == nil {
      selectedID = cards.isEmpty ? nil : cards[min(oldIndex, cards.count - 1)].id
    }
    return true
  }

  func needsForegroundRefresh(now: ContinuousClock.Instant = .now) -> Bool {
    guard status != .restricted else { return false }
    guard status == .current, let lastSuccess else { return true }
    return lastSuccess.duration(to: now) >= .seconds(30)
  }

  func select(_ id: String) {
    guard cards.contains(where: { $0.id == id }) else { return }
    selectedID = id
  }

  func move(by offset: Int) {
    guard let selectedIndex, cards.indices.contains(selectedIndex + offset) else { return }
    selectedID = cards[selectedIndex + offset].id
  }
}
