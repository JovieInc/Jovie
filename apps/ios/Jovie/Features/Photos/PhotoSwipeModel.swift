import Foundation
import Observation
import Photos

/// Work > Photos: today's best recent photos, auto-edited on device.
/// Swipe right keeps the edit (approved pool), left passes, press and hold
/// shows the original. Kept originals and edits are saved on this iPhone.
/// The header says where the photos came from and what the cull skipped;
/// each card says how Vision scored it.
@MainActor
@Observable
final class PhotoSwipeModel {
  enum Phase: Equatable {
    case idle
    case needsAccess
    case denied
    case storageUnavailable
    case loading(String)
    case deck
    case done
  }

  private(set) var phase: Phase = .idle
  private(set) var deck: [PhotoCandidate] = []
  private(set) var summary: PhotoDeckSummary?
  private(set) var index = 0
  private(set) var keptThisSession = 0
  private(set) var keptTotal = 0
  private(set) var canUndo = false
  private(set) var isLimited = false
  private(set) var isSaving = false
  private(set) var saveFailed = false
  @ObservationIgnored private var undoTask: Task<Void, Never>?

  @ObservationIgnored private var ledger = PhotoSwipeLedger()
  @ObservationIgnored private var storage: PhotoSwipeStorage?
  @ObservationIgnored private var loadTask: Task<PhotoDeckBuild, Never>?
  @ObservationIgnored private var loadGeneration = UUID()

  var current: PhotoCandidate? {
    index < deck.count ? deck[index] : nil
  }

  var next: PhotoCandidate? {
    index + 1 < deck.count ? deck[index + 1] : nil
  }

  func start() async {
    guard phase == .idle else { return }
    phase = .loading("Opening Photos")
#if DEBUG
    let arguments = ProcessInfo.processInfo.arguments
    if arguments.contains("-ui-testing-library"), arguments.contains("-ui-testing-photo-fixture") {
      let fixture = await Task.detached { PhotoDeckRenderer.fixtureDeck() }.value
      finishLoading(fixture)
      return
    }
#endif
    do {
      let loaded = try await Task.detached(priority: .userInitiated) {
        let storage = try PhotoSwipeStorage.standard()
        return (storage, try storage.loadLedger())
      }.value
      storage = loaded.0
      ledger = loaded.1
    } catch {
      phase = .storageUnavailable
      return
    }
    keptTotal = ledger.keptCount
    refreshAccess(opening: true)
  }

  func refreshAccess(opening: Bool = false) {
    guard storage != nil, !isSaving else { return }
    let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
    let changed = isLimited != (status == .limited)
    isLimited = status == .limited
    switch status {
    case .authorized, .limited:
      if opening || changed || phase == .denied || phase == .needsAccess {
        canUndo = false
        loadDeck()
      }
    case .denied, .restricted:
      loadTask?.cancel()
      loadGeneration = UUID()
      loadTask = nil
      deck = []
      index = 0
      canUndo = false
      phase = .denied
    default:
      phase = .needsAccess
    }
  }

  func requestAccess() {
    Task {
      let status = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
      isLimited = status == .limited
      switch status {
      case .authorized, .limited:
        loadDeck()
      default:
        phase = .denied
      }
    }
  }

  func retryOpening() async {
    phase = .idle
    await start()
  }

  func loadDeck() {
    guard !isSaving, !canUndo else { return }
    loadTask?.cancel()
    let generation = UUID()
    loadGeneration = generation
    phase = .loading("Opening Apple Photos")
    let snapshot = ledger
    let report: @Sendable (String) -> Void = { [weak self] message in
      Task { @MainActor in
        guard let self, self.loadGeneration == generation, case .loading = self.phase else { return }
        self.phase = .loading(message)
      }
    }
    let build = Task.detached(priority: .userInitiated) {
      await PhotoDeckRenderer.buildDeck(
        skip: { snapshot.hasDecided(localIdentifier: $0) },
        limit: snapshot.remainingToday(),
        progress: report
      )
    }
    loadTask = build
    Task {
      let built = await build.value
      guard loadGeneration == generation else { return }
      loadTask = nil
      finishLoading(built)
    }
  }

  private func finishLoading(_ built: PhotoDeckBuild) {
    report(built.summary)
    deck = built.deck
    summary = built.summary
    index = 0
    keptThisSession = 0
    canUndo = false
    phase = built.deck.isEmpty ? .done : .deck
  }

  private func report(_ summary: PhotoDeckSummary) {
    var context: ObservabilityContext = summary.stageCounts
    context["daily_limit_reached"] = summary.dailyLimitReached
    context["limited_access"] = summary.limitedAccess
    Observability.addBreadcrumb(.photoDeckBuilt, context: context)
    if summary.isUnexplainedEmpty {
      Observability.captureMessage(.photoDeckEmpty, level: .warning, context: context)
    }
  }

  func decide(keep: Bool) async {
    guard phase == .deck, let candidate = current, !isSaving else { return }
    isSaving = true
    saveFailed = false
    defer {
      isSaving = false
      refreshAccess()
    }
    let now = Date()
    let key = ledger.assetKey(for: candidate.id)
    var pending: PhotoSwipePendingKeep?
    if keep {
      pending = PhotoSwipePendingKeep(
        assetKey: key,
        decidedAt: now,
        fileName: "\(key).plist",
        filters: candidate.filters
      )
    }
    var updated = ledger
    updated.record(
      PhotoSwipeVerdict(
        assetKey: key,
        kind: keep ? .keep : .pass,
        decidedAt: now,
        score: candidate.score,
        engine: PhotoDeckRenderer.engine
      ),
      keep: pending
    )
    let snapshot = updated
    let file = pending?.fileName
    do {
      if let storage {
        try await Task.detached(priority: .utility) {
          if let file {
            try storage.writeKeep(original: candidate.originalJPEG, edited: candidate.editedJPEG, name: file)
          }
          do { try storage.save(snapshot) } catch {
            if let file { storage.deleteKeep(name: file) }
            throw error
          }
        }.value
      }
    } catch {
      saveFailed = true
      return
    }
    ledger = updated
    if pending != nil { keptThisSession += 1 }
    keptTotal = ledger.keptCount
    canUndo = true
    undoTask?.cancel()
    let remaining = max(0, PhotoSwipeLedger.undoWindow - Date().timeIntervalSince(now))
    undoTask = Task { [weak self] in
      do { try await Task.sleep(for: .seconds(remaining)) }
      catch { return }
      self?.canUndo = false
    }
    advance()
  }

  func undo() async {
    guard index > 0, canUndo, !isSaving else { return }
    var updated = ledger
    guard let undone = updated.undoLast() else {
      canUndo = false
      return
    }
    isSaving = true
    saveFailed = false
    defer {
      isSaving = false
      refreshAccess()
    }
    let snapshot = updated
    let file = undone.fileToDelete
    do {
      if let storage {
        try await Task.detached(priority: .utility) {
          try storage.save(snapshot)
          if let file { storage.deleteKeep(name: file) }
        }.value
      }
    } catch {
      saveFailed = true
      return
    }
    ledger = updated
    if file != nil { keptThisSession -= 1 }
    keptTotal = ledger.keptCount
    index -= 1
    undoTask?.cancel()
    canUndo = false
    phase = .deck
  }

  private func advance() {
    index += 1
    if index >= deck.count { phase = .done }
  }
}
