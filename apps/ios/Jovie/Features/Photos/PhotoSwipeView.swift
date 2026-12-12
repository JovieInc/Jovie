import Observation
import Photos
import PhotosUI
import SwiftUI
import UIKit

/// Library > Photos: today's best recent photos, auto-edited on device.
/// Swipe right keeps the edit (approved pool), left passes, press and hold
/// shows the original. Kept originals and edits are saved on this iPhone.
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
  @ObservationIgnored private var loadTask: Task<[PhotoCandidate], Never>?
  @ObservationIgnored private var loadGeneration = UUID()

  var current: PhotoCandidate? {
    index < deck.count ? deck[index] : nil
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
    phase = .loading("Finding your best recent photos")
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

  private func finishLoading(_ built: [PhotoCandidate]) {
    deck = built
    index = 0
    keptThisSession = 0
    canUndo = false
    phase = built.isEmpty ? .done : .deck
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

struct PhotoSwipeView: View {
  let model: PhotoSwipeModel
  @State private var drag: CGSize = .zero
  @State private var showsOriginal = false
  @Environment(\.openURL) private var openURL
  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private let commitDistance: CGFloat = 110

  var body: some View {
    Group {
      switch model.phase {
      case .idle, .needsAccess:
        message(
          title: "Your best photos, edited",
          detail: "Jovie picks your best shots from the last 30 days and gives each one Apple's auto-enhance, right on this iPhone. Swipe right to keep.",
          actionTitle: "Allow Photos",
          action: model.requestAccess
        )
      case .denied:
        message(
          title: "Photos access is off",
          detail: "Turn on Photos for Jovie in Settings to see your edited shots.",
          actionTitle: "Open Settings",
          action: openSettings
        )
      case .storageUnavailable:
        message(
          title: "Photos couldn’t open",
          detail: "Try again to load your saved photo decisions.",
          actionTitle: "Try Again",
          action: { Task { await model.retryOpening() } }
        )
      case let .loading(text):
        VStack(spacing: JovieSpacing.medium) {
          Spacer(minLength: 80)
          ProgressView().tint(JovieColor.textSecondary)
          Text(text)
            .font(JovieFont.body(size: 14))
            .foregroundStyle(JovieColor.textSecondary)
            .accessibilityIdentifier("photo-swipe-loading")
          Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity)
      case .deck:
        deck
      case .done:
        message(
          title: model.keptThisSession == 1
            ? "1 new photo added to your queue"
            : "\(model.keptThisSession) new photos added to your queue",
          detail: "They're saved on this iPhone and nothing is posted. \(model.keptTotal) kept so far.",
          actionTitle: "Look for more",
          action: model.loadDeck
        )
        .disabled(model.isSaving || model.canUndo)
      }
    }
    .overlay(alignment: .bottom) {
      VStack(spacing: JovieSpacing.small) {
        if model.saveFailed {
          Text("Couldn’t save. Try again.")
            .font(JovieFont.body(size: 14))
            .foregroundStyle(JovieColor.textPrimary)
        }
        if model.canUndo {
          Button("Undo") { Task { await model.undo() } }
            .font(JovieFont.body(size: 15))
            .foregroundStyle(JovieColor.textPrimary)
            .padding(.horizontal, JovieSpacing.large)
            .frame(minHeight: 44)
            .background(JovieColor.surface2, in: Capsule())
            .accessibilityIdentifier("photo-swipe-undo")
            .disabled(model.isSaving)
        }
      }
      .padding(.bottom, model.phase == .deck ? 72 : JovieSpacing.small)
    }
    .safeAreaInset(edge: .top, spacing: 0) {
      if model.isLimited {
        Button("Manage photo access", action: selectMorePhotos)
          .font(JovieFont.body(size: 14))
          .foregroundStyle(JovieColor.textPrimary)
          .frame(minHeight: 44)
          .disabled(model.isSaving || model.canUndo)
      }
    }
    .task { await model.start() }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { model.refreshAccess() }
    }
    // Give the surface its own element so its identifier stays off the card and controls.
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("photo-swipe")
  }

  private var deck: some View {
    VStack(spacing: JovieSpacing.medium) {
      if let candidate = model.current {
        card(candidate)
          .id(candidate.id)
      }
      HStack {
        Text("\(min(model.index + 1, model.deck.count)) of \(model.deck.count)")
          .font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textTertiary)
          .monospacedDigit()
        Spacer(minLength: 0)
        Text(showsOriginal ? "Original" : "Edited")
          .font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textTertiary)
      }
      .padding(.horizontal, JovieSpacing.xSmall)
      controls
    }
    .padding(.horizontal, JovieSpacing.large)
    .padding(.top, JovieSpacing.small)
    .padding(.bottom, JovieSpacing.large)
  }

  private func card(_ candidate: PhotoCandidate) -> some View {
    Image(uiImage: showsOriginal ? candidate.original : candidate.edited)
      .resizable()
      .scaledToFill()
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .clipShape(RoundedRectangle(cornerRadius: JovieRadius.xLarge, style: .continuous))
      .contentShape(RoundedRectangle(cornerRadius: JovieRadius.xLarge, style: .continuous))
      .offset(x: drag.width, y: drag.height * 0.15)
      .rotationEffect(.degrees(reduceMotion ? 0 : Double(drag.width / 24)))
      .gesture(
        DragGesture(minimumDistance: 16)
          .onChanged { value in
            guard !reduceMotion, !model.isSaving,
                  abs(value.translation.width) > abs(value.translation.height)
            else { return }
            drag.width = max(-120, min(120, value.translation.width))
          }
          .onEnded { value in
            let horizontal = value.translation.width
            withAnimation(reduceMotion ? nil : .spring(duration: 0.25)) { drag = .zero }
            guard abs(horizontal) > abs(value.translation.height) * 1.2,
                  abs(horizontal) > commitDistance
            else { return }
            commit(keep: horizontal > 0)
          }
      )
      .onLongPressGesture(minimumDuration: 0.2, maximumDistance: 12) {
      } onPressingChanged: { pressing in
        showsOriginal = pressing
      }
      .accessibilityElement()
      .accessibilityLabel("\(showsOriginal ? "Original" : "Edited") photo \(model.index + 1) of \(model.deck.count)")
      .accessibilityAction(named: "Keep") { commit(keep: true) }
      .accessibilityAction(named: "Pass") { commit(keep: false) }
      .accessibilityIdentifier("photo-swipe-card")
  }

  private var controls: some View {
    HStack(spacing: JovieSpacing.xLarge) {
      controlButton("xmark", label: "Pass", id: "photo-swipe-pass") { commit(keep: false) }
      controlButton("checkmark", label: "Keep", id: "photo-swipe-keep") { commit(keep: true) }
    }
    .disabled(model.isSaving)
  }

  private func controlButton(
    _ symbol: String,
    label: String,
    id: String,
    action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      Image(systemName: symbol)
        .font(.system(size: 18, weight: .semibold))
        .foregroundStyle(JovieColor.textPrimary)
        .frame(width: 56, height: 56)
        .background(Circle().fill(JovieColor.surface2))
        .overlay(Circle().stroke(JovieColor.borderSubtle, lineWidth: 1))
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
    .accessibilityIdentifier(id)
  }

  private func commit(keep: Bool) {
    guard !model.isSaving else { return }
    withAnimation(reduceMotion ? nil : .spring(duration: 0.25)) { drag = .zero }
    showsOriginal = false
    Task { await model.decide(keep: keep) }
  }

  private func message(
    title: String,
    detail: String,
    actionTitle: String,
    action: @escaping () -> Void
  ) -> some View {
    VStack(spacing: JovieSpacing.medium) {
      Spacer(minLength: 80)
      Text(title)
        .font(JovieFont.display(size: 20))
        .foregroundStyle(JovieColor.textPrimary)
        .multilineTextAlignment(.center)
      Text(detail)
        .font(JovieFont.body(size: 14))
        .foregroundStyle(JovieColor.textSecondary)
        .multilineTextAlignment(.center)
      Button(action: action) {
        Text(actionTitle)
          .font(JovieFont.body(size: 15))
          .foregroundStyle(JovieColor.textInverse)
          .padding(.horizontal, JovieSpacing.xLarge)
          .frame(height: 44)
          .background(Capsule().fill(JovieColor.buttonPrimaryBackground))
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("photo-swipe-action")
      Spacer(minLength: 0)
    }
    .padding(.horizontal, JovieSpacing.xLarge)
    .frame(maxWidth: .infinity)
  }

  private func selectMorePhotos() {
    guard let scene = UIApplication.shared.connectedScenes
      .compactMap({ $0 as? UIWindowScene })
      .first(where: { $0.activationState == .foregroundActive }),
      var presenter = scene.keyWindow?.rootViewController
    else { return }
    while let next = presenter.presentedViewController { presenter = next }
    PHPhotoLibrary.shared().presentLimitedLibraryPicker(from: presenter) { _ in
      Task { @MainActor in model.loadDeck() }
    }
  }

  private func openSettings() {
    if let url = URL(string: UIApplication.openSettingsURLString) {
      openURL(url)
    }
  }
}
