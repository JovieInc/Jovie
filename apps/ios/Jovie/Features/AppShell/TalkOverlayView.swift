import SwiftUI

/// Full-screen Talk overlay (JOV-3636 / #10380). Single global voice entry from
/// the shell Talk FAB — composer has no mic. On-device Speech captures a memo;
/// the second activation finishes and submits it. `onInsertDraft` preserves a
/// transcript only when direct completion fails and needs explicit recovery.
struct TalkOverlayView: View {
  @Bindable var voiceCaptureService: VoiceCaptureService
  let onCancel: () -> Void
  /// Recovery-only: inserts a preserved transcript into the editable composer.
  let onInsertDraft: (String) -> Void
  /// Normal and App Shortcut paths submit on the second deliberate activation.
  var autoSubmit = true
  var unavailableMessage: String? = nil
  var listeningCue: String = EyesFreeCaptureDestination.jovie.listeningCue
  var onSubmit: (String) -> Void = { _ in }

  @State private var phase: Phase = .starting
  @State private var reviewDraft = ""
  /// The iPhone setting that stops Talk, which only Settings can change.
  @State private var denied: VoiceCaptureError?
  /// Talk listened and nothing usable came back, unlike a start that failed.
  @State private var heardNothing = false
  @State private var localError: String?
  /// Blocks double-taps while finish/insert is in flight.
  @State private var isPrimaryBusy = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private enum Phase: Equatable {
    case starting
    case recording
    case reviewing
    case submitting
    case unavailable
  }

  var body: some View {
    ZStack {
      JovieColor.backgroundBase.opacity(denied != nil || stop != nil ? 1 : 0.96)
        .ignoresSafeArea()

      if let stop {
        stopped(stop)
      } else {
        talking
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("talk-overlay")
    // "Talk again when you're back online": the ask box is there to do it.
    .onChange(of: Connectivity.shared.isOffline) { _, offline in
      if !offline && phase == .unavailable { handleCancel() }
    }
    .task {
      if let fixture = LaunchFixtures.talk {
        if fixture == .microphone { denied = .microphoneDenied }
        if fixture == .speech { denied = .speechDenied }
        return
      }
      if Connectivity.shared.isOffline {
        phase = .unavailable
        return
      }
      if let unavailableMessage {
        localError = unavailableMessage
        phase = .unavailable
        EyesFreeReadback.speak(unavailableMessage)
        return
      }
      await startIfNeeded()
    }
  }

  private var talking: some View {
    VStack(spacing: JovieSpacing.xLarge) {
      HStack {
        Button("Cancel", action: handleCancel)
          .font(JovieFont.body(size: 16, weight: .semibold))
          .foregroundStyle(JovieColor.textSecondary)
          .accessibilityIdentifier("talk-overlay-cancel")

        Spacer()

        Text(titleText)
          .font(JovieFont.body(size: 17, weight: .semibold))
          .foregroundStyle(JovieColor.textPrimary)

        Spacer()

        // Mirror cancel width so the title stays centered (no layout jump).
        Text("Cancel")
          .font(JovieFont.body(size: 16, weight: .semibold))
          .opacity(0)
          .accessibilityHidden(true)
      }
      .padding(.horizontal, JovieSpacing.large)
      .padding(.top, JovieSpacing.large)

      if let denied {
        ScrollView {
          JovieEmptyState(
            artwork: .microphone,
            title: denied == .speechDenied ? "Jovie can’t write this down" : "Jovie can’t hear you",
            detail: denied == .speechDenied
              ? "Turn on speech recognition for Jovie in Settings."
              : "Turn on the microphone for Jovie in Settings.",
            action: .settings
          )
          .padding(.horizontal, JovieSpacing.large)
        }
      } else {
        recordingControls
      }
    }
  }

  /// Why Talk stopped, in the bar's place, with what to do about it.
  private enum Stop {
    case offline
    case nothing(String)
    case cutOff(String)
  }

  private var stop: Stop? {
    switch LaunchFixtures.talk {
    case .talkOffline: return .offline
    case .nothingHeard: return .nothing("Say it again, a little closer")
    case .cutOff: return .cutOff("Remind me to send the stems to")
    default: break
    }
    if denied != nil { return nil }
    if phase == .unavailable, Connectivity.shared.isOffline
      || unavailableMessage == EyesFreeCaptureGate.offlineMessage { return .offline }
    if isStartFailed { return .nothing(heardNothing ? "Say it again, a little closer" : "Try again in a moment") }
    if isPausedWithoutTranscript { return .nothing("Say it again, a little closer") }
    if phase == .recording, !voiceCaptureService.isRecording, voiceCaptureService.canFinish { return .cutOff(transcriptDisplay) }
    return nil
  }

  private func stopped(_ stop: Stop) -> some View {
    let words: String
    let notice: JovieBarNotice
    switch stop {
    case .offline:
      words = "You’re offline"
      notice = .init(title: "Jovie can’t hear you yet", fact: "Talk again when you’re back online",
                     closes: true)
    case .nothing(let fact):
      words = "Didn’t catch that"
      notice = .init(title: "Nothing came through", fact: fact, pill: "Try again", closes: true)
    case .cutOff(let heard):
      words = heard
      notice = .init(title: "That got cut off", fact: "Jovie kept this much",
                     quiet: "Start over", pill: "Send", closes: true)
    }
    var isCutOff = false
    if case .cutOff = stop { isCutOff = true }
    return GeometryReader { proxy in
      ScrollView {
        Text("\(words)\(Text(verbatim: isCutOff ? "|" : "").foregroundColor(JovieColor.dockVoice))")
          .font(JovieFont.display(size: 28, weight: .regular))
          .tracking(-0.9)
          .foregroundStyle(JovieColor.textPrimary)
          .multilineTextAlignment(.center)
          .accessibilityLabel(words)
          .accessibilityIdentifier("talk-overlay-transcript")
          .padding(.horizontal, 32)
          .frame(maxWidth: .infinity, minHeight: proxy.size.height)
      }
      .scrollBounceBehavior(.basedOnSize)
    }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      JovieBar(state: .notice(notice), primary: { Task { await handlePrimaryAction() } },
               secondary: { Task { await startOver() } }, askAbout: handleCancel, ask: { EmptyView() })
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("talk-stopped")
    }
  }

  private func startOver() async {
    voiceCaptureService.cancel()
    localError = nil
    phase = .starting
    await startIfNeeded()
  }

  @ViewBuilder
  private var recordingControls: some View {
    Spacer(minLength: JovieSpacing.xLarge)

    pulsingOrb
      .accessibilityLabel(orbAccessibilityLabel)

    VStack(spacing: JovieSpacing.medium) {
      Text(statusText)
        .font(JovieFont.body(size: 15, weight: .medium))
        .foregroundStyle(JovieColor.textTertiary)
        .frame(minHeight: 20)

      // Fixed-height transcript / draft region so starting → recording →
      // reviewing never shifts the action bar.
      Group {
        if phase == .reviewing {
          TextField("Action draft", text: $reviewDraft, axis: .vertical)
            .font(JovieFont.display(size: 22))
            .foregroundStyle(JovieColor.textPrimary)
            .multilineTextAlignment(.center)
            .lineLimit(3...6)
            .textInputAutocapitalization(.sentences)
            .accessibilityIdentifier("talk-overlay-draft-field")
        } else {
          Text(transcriptDisplay)
            .font(JovieFont.display(size: 22))
            .foregroundStyle(JovieColor.textPrimary)
            .multilineTextAlignment(.center)
            .accessibilityIdentifier("talk-overlay-transcript")
        }
      }
      .frame(maxWidth: 320, minHeight: 96, maxHeight: 160, alignment: .top)
      .padding(.horizontal, JovieSpacing.xLarge)

      recognitionModeCaption
        .font(JovieFont.body(size: 13))
        .foregroundStyle(JovieColor.textTertiary)
        .frame(minHeight: 18)

      // Reserved error slot — opacity only, no height collapse.
      Text(displayedError ?? " ")
        .font(JovieFont.body(size: 14))
        .foregroundStyle(displayedError == nil ? .clear : JovieColor.errorText)
        .multilineTextAlignment(.center)
        .padding(.horizontal, JovieSpacing.large)
        .frame(minHeight: 40)
        .accessibilityIdentifier("talk-overlay-error")
        .accessibilityHidden(displayedError == nil)
    }

    Spacer(minLength: JovieSpacing.xLarge)

    HStack(spacing: JovieSpacing.large) {
      Button(action: handleCancel) {
        Text("Cancel")
          .frame(maxWidth: .infinity)
      }
      .buttonStyle(JoviePillButtonStyle(filled: false))
      .accessibilityIdentifier("talk-overlay-cancel-pill")

      Button {
        Task { await handlePrimaryAction() }
      } label: {
        Text(primaryActionTitle)
          .frame(maxWidth: .infinity)
      }
      .buttonStyle(JoviePillButtonStyle(filled: true))
      .disabled(!canPrimary || isPrimaryBusy)
      // Stable id used by UI tests (primary action: Send / recovery draft).
      .accessibilityIdentifier("talk-overlay-send")
    }
    .padding(.horizontal, JovieSpacing.xLarge)
    .padding(.bottom, JovieSpacing.xxLarge)
  }

  private var displayedError: String? {
    localError ?? voiceCaptureService.lastErrorMessage
  }

  private var titleText: String {
    phase == .reviewing ? "Recover" : phase == .unavailable ? "Unavailable" : "Talk"
  }

  /// Capture stopped early (interruption, route loss, recognizer finished or
  /// failed) with nothing usable — the primary action becomes Retry.
  private var isPausedWithoutTranscript: Bool {
    // `!isPrimaryBusy` keeps this false during finish()'s settle window,
    // where isRecording is already false but the send is in flight.
    phase == .recording && !isPrimaryBusy
      && !voiceCaptureService.isRecording && !voiceCaptureService.canFinish
  }

  /// start() threw (permissions, recognizer, audio session). Offer Retry
  /// instead of parking the user on a disabled "Starting…".
  private var isStartFailed: Bool {
    phase == .starting && localError != nil && !voiceCaptureService.isRecording
  }

  private var statusText: String {
    switch phase {
    case .starting: "Starting…"
    case .recording: voiceCaptureService.isRecording ? listeningCue : "Paused"
    case .reviewing: "Review recovered transcript"
    case .submitting: "Sending…"
    case .unavailable: unavailableMessage ?? EyesFreeCaptureGate.unavailableMessage
    }
  }

  private var primaryActionTitle: String {
    if phase == .reviewing { return "Use Draft" }
    if phase == .submitting { return "Sending" }
    if phase == .unavailable { return "Retry" }
    if isPausedWithoutTranscript || isStartFailed { return "Retry" }
    if phase == .recording, autoSubmit { return "Send" }
    return "Done"
  }

  private var canPrimary: Bool {
    switch phase {
    case .starting:
      isStartFailed
    case .submitting, .unavailable:
      false
    case .recording:
      isPausedWithoutTranscript
        || VoiceMemoActionDraft.isReady(voiceCaptureService.transcriptPreview)
    case .reviewing:
      VoiceMemoActionDraft.isReady(reviewDraft)
    }
  }

  private var transcriptDisplay: String {
    let preview = voiceCaptureService.transcriptPreview
      .trimmingCharacters(in: .whitespacesAndNewlines)
    if preview.isEmpty {
      return "Say something…"
    }
    return preview
  }

  private var orbAccessibilityLabel: String {
    switch phase {
    case .starting:
      "Starting microphone"
    case .recording:
      "Listening"
    case .reviewing:
      "Transcript ready"
    case .submitting:
      "Sending capture"
    case .unavailable:
      "Capture unavailable"
    }
  }

  @ViewBuilder
  private var recognitionModeCaption: some View {
    if phase == .recording || phase == .reviewing || phase == .submitting {
      if voiceCaptureService.isUsingOnDeviceRecognition {
        Text("On-device transcription")
          .accessibilityIdentifier("talk-overlay-on-device")
      } else {
        Text("Network transcription (on-device unavailable)")
          .accessibilityIdentifier("talk-overlay-network-fallback")
      }
    } else {
      Text(" ")
        .accessibilityHidden(true)
    }
  }

  private var pulsingOrb: some View {
    let level = phase == .recording ? voiceCaptureService.audioLevel : 0
    let base: CGFloat = 120
    let scale = reduceMotion ? 1 : 1 + CGFloat(level) * 0.18

    return ZStack {
      Circle()
        .fill(JovieColor.accent.opacity(0.18))
        .frame(width: base + 48, height: base + 48)
        .scaleEffect(scale)
      Circle()
        .fill(JovieColor.accent.opacity(0.35))
        .frame(width: base + 16, height: base + 16)
        .scaleEffect(scale)
      Circle()
        .fill(Color.white)
        .frame(width: base, height: base)
      Image(systemName: phase == .reviewing ? "text.badge.checkmark" : "mic.fill")
        .font(.system(size: 36, weight: .bold))
        .foregroundStyle(JovieColor.backgroundBase)
    }
    .animation(
      reduceMotion ? nil : JovieMotion.easeOut(duration: JovieMotion.fastDuration),
      value: level
    )
  }

  private func startIfNeeded() async {
    guard phase == .starting || phase == .recording else { return }
    guard unavailableMessage == nil else {
      phase = .unavailable
      localError = unavailableMessage
      return
    }
    guard !voiceCaptureService.isRecording else {
      phase = .recording
      return
    }
    phase = .starting
    localError = nil
    heardNothing = false
    do {
      if autoSubmit {
        EyesFreeReadback.speak(listeningCue)
      }
      try await voiceCaptureService.start()
      phase = .recording
    } catch {
      let reason = error as? VoiceCaptureError
      denied = reason == .microphoneDenied || reason == .speechDenied ? reason : nil
      localError = (error as? LocalizedError)?.errorDescription
        ?? "Voice is unavailable."
      voiceCaptureService.cancel()
      phase = .starting
    }
  }

  private func handleCancel() {
    voiceCaptureService.cancel()
    reviewDraft = ""
    phase = .starting
    onCancel()
  }

  private func handlePrimaryAction() async {
    guard !isPrimaryBusy else { return }
    isPrimaryBusy = true
    defer { isPrimaryBusy = false }

    switch phase {
    case .starting:
      guard isStartFailed else { return }
      localError = nil
      await startIfNeeded()
    case .unavailable, .submitting:
      return
    case .recording:
      // `isPrimaryBusy` is already set here, so look past it.
      if !voiceCaptureService.isRecording && !voiceCaptureService.canFinish {
        await startOver()
        return
      }
      if autoSubmit {
        await finishAndSubmit()
      } else {
        await finishIntoReview()
      }
    case .reviewing:
      let draft = VoiceMemoActionDraft.make(fromTranscript: reviewDraft)
      guard VoiceMemoActionDraft.isReady(draft) else {
        localError = VoiceCaptureError.emptyTranscript.errorDescription
        return
      }
      onInsertDraft(draft)
    }
  }

  private func finishAndSubmit() async {
    let recoverableTranscript = VoiceMemoActionDraft.make(
      fromTranscript: voiceCaptureService.transcriptPreview
    )
    do {
      let result = try await voiceCaptureService.finish()
      localError = nil
      phase = .submitting
      onSubmit(result.transcript)
    } catch {
      localError = (error as? LocalizedError)?.errorDescription
        ?? "Nothing heard."
      voiceCaptureService.cancel()
      if VoiceMemoActionDraft.isReady(recoverableTranscript) {
        reviewDraft = recoverableTranscript
        phase = .reviewing
        return
      }
      // Stay stopped, so the person sees why before they talk again.
      heardNothing = true
      phase = .starting
    }
  }

  private func finishIntoReview() async {
    do {
      let result = try await voiceCaptureService.finish()
      reviewDraft = result.transcript
      localError = nil
      phase = .reviewing
    } catch {
      localError = (error as? LocalizedError)?.errorDescription
        ?? "Nothing heard."
      // Stay open so the user can retry; restart capture after a clean cancel.
      voiceCaptureService.cancel()
      phase = .starting
      await startIfNeeded()
    }
  }
}
