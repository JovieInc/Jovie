import Observation
import Photos
import PhotosUI
import SwiftUI
import UIKit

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
    deck = built.deck
    summary = built.summary
    index = 0
    keptThisSession = 0
    canUndo = false
    phase = built.deck.isEmpty ? .done : .deck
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
  /// The card that is flying off screen; hidden until the model advances so
  /// it never snaps back to the centre between the swipe and the next card.
  @State private var departingID: String?
  @Environment(\.openURL) private var openURL
  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private let commitDistance: CGFloat = 110
  private let flyDistance: CGFloat = 640

  var body: some View {
    Group {
      switch model.phase {
      case .idle, .needsAccess:
        message(
          title: "Your best photos, edited",
          detail: "Jovie scores every photo from the last \(PhotoDeckRenderer.lookbackDays) days in Apple Photos on this iPhone, keeps the strongest \(PhotoDeckRenderer.deckSize), and gives each one Apple's auto-enhance. Nothing leaves your phone. Swipe right to keep.",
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
            .monospacedDigit()
            .multilineTextAlignment(.center)
            .accessibilityIdentifier("photo-swipe-loading")
          Spacer(minLength: 0)
        }
        .padding(.horizontal, JovieSpacing.xLarge)
        .frame(maxWidth: .infinity)
      case .deck:
        deck
      case .done:
        message(
          title: model.keptThisSession == 1
            ? "1 new photo added to your queue"
            : "\(model.keptThisSession) new photos added to your queue",
          detail: doneDetail,
          actionTitle: "Look for more",
          action: model.loadDeck
        )
        .disabled(model.isSaving || model.canUndo)
        .overlay(alignment: .bottom) {
          VStack(spacing: JovieSpacing.small) {
            saveFailedNote
            if model.canUndo { undoButton }
          }
          .padding(.bottom, JovieSpacing.large)
        }
      }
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

  private var doneDetail: String {
    var lines = ["They're saved on this iPhone and nothing is posted. \(model.keptTotal) kept so far."]
    if let summary = model.summary {
      lines.append("\(summary.countLine) \(summary.sourceLine.lowercasedFirst).")
    }
    return lines.joined(separator: "\n\n")
  }

  // MARK: Deck

  private var deck: some View {
    VStack(spacing: JovieSpacing.medium) {
      if let summary = model.summary { sourceHeader(summary) }
      cardStack
      if let candidate = model.current {
        reason(candidate)
      }
      saveFailedNote
      controls
    }
    .padding(.horizontal, JovieSpacing.large)
    .padding(.top, JovieSpacing.xSmall)
    .padding(.bottom, JovieSpacing.medium)
  }

  private func sourceHeader(_ summary: PhotoDeckSummary) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(summary.sourceLine)
        .font(JovieFont.body(size: 13))
        .foregroundStyle(JovieColor.textSecondary)
      Text([summary.countLine + ".", summary.skippedLine].compactMap { $0 }.joined(separator: " "))
        .font(JovieFont.body(size: 12))
        .foregroundStyle(JovieColor.textTertiary)
        .monospacedDigit()
        .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("photo-swipe-source")
  }

  /// The next card waits underneath so a swipe reveals it instead of
  /// popping it in. Both fit inside the space left for the stack.
  private var cardStack: some View {
    ZStack {
      if let next = model.next {
        photo(next.edited)
          .scaleEffect(0.94)
          .opacity(0.5)
          .accessibilityHidden(true)
      }
      if let candidate = model.current {
        card(candidate)
          .id(candidate.id)
          .opacity(departingID == candidate.id ? 0 : 1)
          .transition(.opacity)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: model.index)
    .background {
      // The whole stack owns horizontal swipes, so the shell's edge swipe
      // does not open the side menu while a card is being swiped.
      GeometryReader { proxy in
        Color.clear.preference(
          key: AppShellRailSwipeExclusionFramesKey.self,
          value: [proxy.frame(in: .named("app-shell"))]
        )
      }
    }
  }

  /// Fits the whole photo, never crops it: the swipe is a call on the
  /// frame as shot.
  private func photo(_ image: UIImage) -> some View {
    Image(uiImage: image)
      .resizable()
      .scaledToFit()
      .clipShape(RoundedRectangle(cornerRadius: JovieRadius.xLarge, style: .continuous))
      .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func card(_ candidate: PhotoCandidate) -> some View {
    photo(showsOriginal ? candidate.original : candidate.edited)
      .overlay(alignment: .top) { swipeHint }
      .contentShape(Rectangle())
      .offset(x: drag.width, y: drag.height)
      .rotationEffect(.degrees(reduceMotion ? 0 : Double(max(-8, min(8, drag.width / 28)))))
      .gesture(
        DragGesture(minimumDistance: 12)
          .onChanged { value in
            guard !reduceMotion, !model.isSaving, departingID == nil,
                  abs(value.translation.width) > abs(value.translation.height)
            else { return }
            drag = CGSize(width: value.translation.width, height: value.translation.height * 0.1)
          }
          .onEnded { value in
            let horizontal = value.predictedEndTranslation.width
            guard departingID == nil,
                  abs(value.translation.width) > abs(value.translation.height) * 1.2,
                  abs(horizontal) > commitDistance
            else {
              withAnimation(reduceMotion ? nil : .spring(duration: 0.25)) { drag = .zero }
              return
            }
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

  /// "Keep" or "Pass" fades in as the card leans, so the swipe reads before
  /// it commits.
  private var swipeHint: some View {
    let progress = min(1, abs(drag.width) / commitDistance)
    return Text(drag.width >= 0 ? "Keep" : "Pass")
      .font(JovieFont.body(size: 15))
      .foregroundStyle(JovieColor.textPrimary)
      .padding(.horizontal, JovieSpacing.medium)
      .frame(minHeight: 32)
      .background(JovieColor.surface2, in: Capsule())
      .padding(.top, JovieSpacing.medium)
      .opacity(departingID == nil ? progress : 0)
      .accessibilityHidden(true)
  }

  private func reason(_ candidate: PhotoCandidate) -> some View {
    VStack(spacing: 2) {
      HStack {
        Text(PhotoReason.scoreLine(
          candidate.breakdown,
          rank: candidate.rank,
          of: model.summary?.checked ?? model.deck.count
        ))
        Spacer(minLength: JovieSpacing.small)
        Text("\(min(model.index + 1, model.deck.count)) of \(model.deck.count)")
      }
      .font(JovieFont.body(size: 13))
      .foregroundStyle(JovieColor.textSecondary)
      HStack {
        Text(PhotoReason.editLine(candidate.filters))
        Spacer(minLength: JovieSpacing.small)
        Text(showsOriginal ? "Original" : "Edited · hold for original")
      }
      .font(JovieFont.body(size: 12))
      .foregroundStyle(JovieColor.textTertiary)
    }
    .lineLimit(1)
    .minimumScaleFactor(0.85)
    .monospacedDigit()
    .padding(.horizontal, JovieSpacing.xSmall)
  }

  @ViewBuilder
  private var saveFailedNote: some View {
    if model.saveFailed {
      Text("Couldn’t save. Try again.")
        .font(JovieFont.body(size: 14))
        .foregroundStyle(JovieColor.textPrimary)
    }
  }

  private var controls: some View {
    HStack(spacing: JovieSpacing.xLarge) {
      controlButton("xmark", label: "Pass", id: "photo-swipe-pass") { commit(keep: false) }
      // Undo sits in the row (not over the card) and keeps its slot when
      // hidden, so the buttons never shift.
      undoButton
        .opacity(model.canUndo ? 1 : 0)
        .disabled(!model.canUndo)
        .accessibilityHidden(!model.canUndo)
      controlButton("checkmark", label: "Keep", id: "photo-swipe-keep") { commit(keep: true) }
    }
    .disabled(model.isSaving || departingID != nil)
  }

  private var undoButton: some View {
    Button("Undo") { Task { await model.undo() } }
      .font(JovieFont.body(size: 15))
      .foregroundStyle(JovieColor.textPrimary)
      .padding(.horizontal, JovieSpacing.large)
      .frame(minHeight: 44)
      .background(JovieColor.surface2, in: Capsule())
      .accessibilityIdentifier("photo-swipe-undo")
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

  /// Flies the card off in the swipe's direction, then records the verdict.
  private func commit(keep: Bool) {
    guard !model.isSaving, departingID == nil, let candidate = model.current else { return }
    showsOriginal = false
    let finish: () -> Void = {
      departingID = candidate.id
      drag = .zero
      Task {
        await model.decide(keep: keep)
        departingID = nil
      }
    }
    if reduceMotion {
      finish()
      return
    }
    withAnimation(.easeIn(duration: 0.18)) {
      drag = CGSize(width: keep ? flyDistance : -flyDistance, height: drag.height)
    } completion: {
      finish()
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

private extension String {
  var lowercasedFirst: String {
    guard let first else { return self }
    return first.lowercased() + dropFirst()
  }
}
