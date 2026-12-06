import Observation
import Photos
import SwiftUI
import UIKit

/// Library > Photos: today's best recent photos, auto-edited on device.
/// Swipe right keeps the edit (approved pool), left passes, press and hold
/// shows the original. Nothing is posted anywhere. Kept edits stay on this
/// iPhone until the private intake ships (JOV-16556), and never before
/// their undo window closes.
@MainActor
@Observable
final class PhotoSwipeModel {
  enum Phase: Equatable {
    case idle
    case needsAccess
    case denied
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

  @ObservationIgnored private var ledger = PhotoSwipeLedger()
  @ObservationIgnored private var storage: PhotoSwipeStorage?
  @ObservationIgnored private var loadTask: Task<Void, Never>?

  var current: PhotoCandidate? {
    index < deck.count ? deck[index] : nil
  }

  func start() async {
    guard phase == .idle else { return }
    let loaded = await Task.detached(priority: .userInitiated) { () -> (PhotoSwipeStorage?, PhotoSwipeLedger) in
      let storage = try? PhotoSwipeStorage.standard()
      return (storage, storage?.loadLedger() ?? PhotoSwipeLedger())
    }.value
    storage = loaded.0
    ledger = loaded.1
    keptTotal = ledger.keptCount
    switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
    case .authorized, .limited:
      loadDeck()
    case .denied, .restricted:
      phase = .denied
    default:
      phase = .needsAccess
    }
  }

  func requestAccess() {
    Task {
      let status = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
      switch status {
      case .authorized, .limited:
        loadDeck()
      default:
        phase = .denied
      }
    }
  }

  func loadDeck() {
    loadTask?.cancel()
    phase = .loading("Finding your best recent photos")
    let snapshot = ledger
    let report: @Sendable (String) -> Void = { [weak self] message in
      Task { @MainActor in self?.showProgress(message) }
    }
    loadTask = Task {
      let built = await Task.detached(priority: .userInitiated) {
        await PhotoDeckRenderer.buildDeck(
          skip: { snapshot.hasDecided(localIdentifier: $0) },
          progress: report
        )
      }.value
      if Task.isCancelled { return }
      finishLoading(built)
    }
  }

  private func showProgress(_ message: String) {
    if case .loading = phase { phase = .loading(message) }
  }

  private func finishLoading(_ built: [PhotoCandidate]) {
    deck = built
    index = 0
    keptThisSession = 0
    canUndo = false
    phase = built.isEmpty ? .done : .deck
  }

  func decide(keep: Bool) {
    guard let candidate = current else { return }
    let now = Date()
    let key = ledger.assetKey(for: candidate.id)
    var pending: PhotoSwipePendingKeep?
    if keep, storage != nil {
      pending = PhotoSwipePendingKeep(
        assetKey: key,
        decidedAt: now,
        editedFileName: "\(key).jpg",
        filters: candidate.filters
      )
    }
    ledger.record(
      PhotoSwipeVerdict(
        assetKey: key,
        kind: keep ? .keep : .pass,
        decidedAt: now,
        score: candidate.score,
        engine: PhotoDeckRenderer.engine
      ),
      keep: pending
    )
    persist(writing: pending.map { ($0.editedFileName, candidate.editedJPEG) })
    if pending != nil { keptThisSession += 1 }
    keptTotal = ledger.keptCount
    canUndo = true
    advance()
  }

  func undo() {
    guard index > 0, let undone = ledger.undoLast() else {
      canUndo = false
      return
    }
    if undone.fileToDelete != nil {
      keptThisSession = max(0, keptThisSession - 1)
    }
    persist(deleting: undone.fileToDelete)
    keptTotal = ledger.keptCount
    index -= 1
    canUndo = index > 0
    phase = .deck
  }

  private func advance() {
    index += 1
    if index >= deck.count { phase = .done }
  }

  /// Disk work runs off the main actor; the ledger snapshot is a value.
  private func persist(writing file: (String, Data)? = nil, deleting name: String? = nil) {
    guard let storage else { return }
    let snapshot = ledger
    Task.detached(priority: .utility) {
      if let file { try? storage.writeEdited(file.1, name: file.0) }
      if let name { storage.deleteEdited(name: name) }
      try? storage.save(snapshot)
    }
  }
}

struct PhotoSwipeView: View {
  @State private var model = PhotoSwipeModel()
  @State private var drag: CGSize = .zero
  @State private var showsOriginal = false
  @Environment(\.openURL) private var openURL
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private let commitDistance: CGFloat = 110

  var body: some View {
    Group {
      switch model.phase {
      case .idle, .needsAccess:
        message(
          title: "Your best photos, edited",
          detail: "Jovie picks your best shots from the last two weeks and gives each one Apple's auto-enhance, right on this iPhone. Swipe right to keep.",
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
            ? "1 photo added to your approved photos"
            : "\(model.keptThisSession) photos added to your approved photos",
          detail: "They're saved on this iPhone and nothing is posted. \(model.keptTotal) kept so far.",
          actionTitle: "Look for more",
          action: model.loadDeck
        )
      }
    }
    .task { await model.start() }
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
        DragGesture()
          .onChanged { drag = $0.translation }
          .onEnded { value in
            if value.translation.width > commitDistance {
              commit(keep: true)
            } else if value.translation.width < -commitDistance {
              commit(keep: false)
            } else {
              withAnimation(.spring(duration: 0.25)) { drag = .zero }
            }
          }
      )
      .onLongPressGesture(minimumDuration: 0.2, maximumDistance: 12) {
      } onPressingChanged: { pressing in
        showsOriginal = pressing
      }
      .accessibilityElement()
      .accessibilityLabel("Edited photo \(model.index + 1) of \(model.deck.count)")
      .accessibilityAction(named: "Keep") { commit(keep: true) }
      .accessibilityAction(named: "Pass") { commit(keep: false) }
      .accessibilityIdentifier("photo-swipe-card")
  }

  private var controls: some View {
    HStack(spacing: JovieSpacing.xLarge) {
      controlButton("xmark", label: "Pass", id: "photo-swipe-pass") { commit(keep: false) }
      controlButton("arrow.uturn.backward", label: "Undo", id: "photo-swipe-undo") {
        drag = .zero
        model.undo()
      }
      .disabled(!model.canUndo)
      .opacity(model.canUndo ? 1 : 0.4)
      controlButton("checkmark", label: "Keep", id: "photo-swipe-keep") { commit(keep: true) }
    }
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
    let exit: CGFloat = keep ? 600 : -600
    if reduceMotion {
      drag = .zero
      model.decide(keep: keep)
      return
    }
    withAnimation(.easeOut(duration: 0.18)) { drag = CGSize(width: exit, height: 0) }
    Task { @MainActor in
      try? await Task.sleep(for: .milliseconds(180))
      drag = .zero
      showsOriginal = false
      model.decide(keep: keep)
    }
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

  private func openSettings() {
    if let url = URL(string: UIApplication.openSettingsURLString) {
      openURL(url)
    }
  }
}
