import Photos
import PhotosUI
import SwiftUI
import UIKit

/// Work > Photos swipe deck. The model (PhotoSwipeModel) owns the ledger,
/// access and loading; this view owns the gestures and layout.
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
          title: doneTitle,
          detail: doneDetail,
          actionTitle: "Look for more",
          action: model.loadDeck
        )
        .disabled(model.isSaving || model.canUndo || model.summary?.dailyLimitReached == true)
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

  private var doneTitle: String {
    if model.keptThisSession == 0, model.summary?.dailyLimitReached == true {
      return "Today's deck is done"
    }
    return model.keptThisSession == 1
      ? "1 new photo added to your queue"
      : "\(model.keptThisSession) new photos added to your queue"
  }

  private var doneDetail: String {
    var lines = ["They're saved on this iPhone and nothing is posted. \(model.keptTotal) kept so far."]
    if let summary = model.summary {
      lines.append("\(summary.countLine). \(summary.sourceLine).")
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
