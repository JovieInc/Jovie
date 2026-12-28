import SwiftUI

enum ChatEmptyGreeting: String, CaseIterable, Sendable {
  case letsGetIt = "Let's get it"
  case readyToStart = "Ready to start?"
  case readyWhenYouAre = "Ready when you are"

  static let lockedCopy = allCases.map(\.rawValue)

  /// Day-stable rotate. Product shows one of the three; the still is Let's get it.
  static func current(at date: Date = .now, calendar: Calendar = .current) -> String {
    let day = calendar.ordinality(of: .day, in: .era, for: date) ?? 0
    return lockedCopy[day % lockedCopy.count]
  }

  static func isLocked(_ copy: String) -> Bool {
    lockedCopy.contains(copy)
  }
}

enum MobileChatEmptyHomePolicy {
  enum GreetingPlacement: Equatable {
    /// Vertically centered in the remaining space above the docked composer.
    case centeredAboveDockedComposer
  }

  static func greetingPlacement() -> GreetingPlacement {
    .centeredAboveDockedComposer
  }

  static func composerIsDockedToBottom() -> Bool {
    true
  }

  static func showsBrandMark() -> Bool {
    false
  }
}

struct MobileChatEmptyGreetingView: View {
  let greeting: String

  var body: some View {
    Text(greeting)
      .font(
        JovieFont.display(
          size: JovieFont.emptyGreetingSize,
          numericWeight: JovieFont.emptyGreetingWeight
        )
      )
      .foregroundStyle(JovieColor.textPrimary)
      .multilineTextAlignment(.center)
      .frame(maxWidth: .infinity)
      .frame(minHeight: 40)
      .accessibilityAddTraits(.isHeader)
      .accessibilityIdentifier("chat-empty-greeting")
  }
}

enum MobileChatKeyboardPolicy {
  /// Dismiss when the assistant starts streaming only if the user has not typed since send.
  static func shouldDismissOnStreamingStart(userEditedSinceSend: Bool) -> Bool {
    !userEditedSinceSend
  }

  static func shouldDismissOnDownwardDrag(translationHeight: CGFloat) -> Bool {
    translationHeight > 40
  }
}

enum MobileChatScrollPolicy {
  /// Auto-stick to the latest message only while the user is still pinned.
  static func shouldAutoScrollToLatest(isAtBottom: Bool) -> Bool {
    isAtBottom
  }

  /// Jump control appears only after the user has scrolled away from latest.
  static func shouldShowJumpToLatest(isAtBottom: Bool) -> Bool {
    !isAtBottom
  }
}

/// Chat transcript motion is fade-only. Offset/scale hitch the list (JOV-5201).
enum MobileChatTranscriptMotion {
  static func rowInsertion(reduceMotion: Bool) -> Animation? {
    reduceMotion ? nil : JovieMotion.easeOut()
  }

  static func jumpToLatest(reduceMotion: Bool) -> Animation? {
    reduceMotion ? nil : JovieMotion.easeOut(duration: JovieMotion.slowDuration)
  }

}

extension EnvironmentValues {
  /// True only when the chat tab is the selected shell surface (not underlay).
  @Entry var chatSurfaceVisible = false
}

struct MobileChatView: View {
  @Bindable var repository: ChatRepository
  @Binding var draft: String
  @Binding var voiceCaptureTrigger: Int
  let webBaseURL: URL
  let onEntityTap: (EntityContextItem) -> Void
  let onRecordVideo: (MobileChatVideoProposalPayload) -> Void

  @FocusState private var isComposerFocused: Bool
  @State private var scrollingByHand = false
  @Environment(ApprovalStore.self) private var approvals: ApprovalStore?
  @Environment(PlanStore.self) private var plan: PlanStore?
  @State private var compactAsk = false
  @Environment(\.dynamicTypeSize) private var barTextSize
  @State private var barFixture = LaunchFixtures.bar()
  @State private var isAtBottom = true
  @State private var userEditedSinceSend = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.chatSurfaceVisible) private var chatSurfaceVisible
  #if DEBUG
  @State private var presentationMonitor = ChatPresentationMonitor.fixture()
  #endif

  init(
    repository: ChatRepository,
    draft: Binding<String>,
    voiceCaptureTrigger: Binding<Int>,
    webBaseURL: URL,
    onEntityTap: @escaping (EntityContextItem) -> Void = { _ in },
    onRecordVideo: @escaping (MobileChatVideoProposalPayload) -> Void = { _ in }
  ) {
    self.repository = repository
    _draft = draft
    _voiceCaptureTrigger = voiceCaptureTrigger
    self.webBaseURL = webBaseURL
    self.onEntityTap = onEntityTap
    self.onRecordVideo = onRecordVideo
  }

  var body: some View {
    ZStack {
      JovieColor.backgroundBase.ignoresSafeArea()

      Group {
        if repository.timeline.isEmpty {
          emptyState
        } else {
          transcriptView
        }
      }
      .safeAreaInset(edge: .bottom, spacing: 0) {
        composerChrome
      }
      BarFixtureStepper(bar: $barFixture)
    }
    .accessibilityElement(children: .contain)
    .contentShape(Rectangle())
    .onTapGesture {
      isComposerFocused = false
    }
    .simultaneousGesture(
      DragGesture(minimumDistance: 24)
        .onChanged { value in
          guard MobileChatKeyboardPolicy.shouldDismissOnDownwardDrag(
            translationHeight: value.translation.height
          ) else { return }
          isComposerFocused = false
        }
    )
    .toolbar {
      ToolbarItemGroup(placement: .keyboard) {
        Spacer()
        Button("Done") {
          isComposerFocused = false
        }
        .accessibilityIdentifier("chat-keyboard-done")
      }
    }
    .task {
      #if DEBUG
      repository.presentationMeasurement = presentationMonitor?.measurement
      #endif
      await repository.refreshConversations()
    }
    .onChange(of: repository.isSending) { _, sending in
      if !sending { Task { await plan?.refresh() } }
    }
    .onChange(of: chatSurfaceVisible) { _, visible in
      notePostIdentityEmptyHomeIfNeeded(isChatSurfaceVisible: visible)
    }
    .onChange(of: repository.timeline.isEmpty) { _, isEmpty in
      if isEmpty {
        notePostIdentityEmptyHomeIfNeeded(isChatSurfaceVisible: chatSurfaceVisible)
      }
    }
    .task(id: emptyHomeDwellTaskID) {
      await observePostIdentityEmptyHomeDwell()
    }
    #if DEBUG
    .environment(\.chatPresentationMonitor, presentationMonitor)
    .onDisappear { presentationMonitor?.measurement.cancel() }
    #endif
    // voiceCaptureTrigger is owned by the shell Talk FAB / App Intents path
    // (JOV-3636). Chat no longer starts capture itself — the shell opens
    // TalkOverlayView when the trigger increments.
  }

  private var emptyHomeDwellTaskID: String {
    "\(chatSurfaceVisible):\(repository.timeline.isEmpty):\(repository.identity.userID)"
  }

  private func notePostIdentityEmptyHomeIfNeeded(isChatSurfaceVisible: Bool) {
    _ = PostIdentityChatMeasurement.noteEmptyChatHomeSeen(
      userID: repository.identity.userID,
      launchMode: LaunchMode.current(),
      isEmpty: repository.timeline.isEmpty,
      isChatSurfaceVisible: isChatSurfaceVisible
    )
  }

  private func observePostIdentityEmptyHomeDwell() async {
    notePostIdentityEmptyHomeIfNeeded(isChatSurfaceVisible: chatSurfaceVisible)
    guard chatSurfaceVisible, repository.timeline.isEmpty else { return }
    do {
      try await Task.sleep(for: PostIdentityChatMeasurement.emptyHomeDwellSeconds)
    } catch {
      return
    }
    guard !Task.isCancelled else { return }
    _ = PostIdentityChatMeasurement.noteEmptyChatHomeDwell(
      userID: repository.identity.userID,
      launchMode: LaunchMode.current(),
      isEmpty: repository.timeline.isEmpty,
      isChatSurfaceVisible: chatSurfaceVisible
    )
  }

  @ViewBuilder
  private var transcriptView: some View {
    ScrollViewReader { proxy in
      ScrollView {
        // The bottom anchor needs the actual height of the newest message.
        // Keep its controls and labels mounted while older rows are recycled.
        VStack(alignment: .leading, spacing: JovieSpacing.large) {
          if ChatTranscriptWindow.shouldOfferLoadEarlier(
            hasMoreOlder: repository.hasMoreOlder
          ) {
            Button {
              Task { await repository.loadOlderMessages() }
            } label: {
              Text("Load Earlier Messages")
                .font(JovieFont.body(size: 14))
                .foregroundStyle(JovieColor.textTertiary)
                .frame(maxWidth: .infinity)
                .frame(minHeight: 32)
            }
            .buttonStyle(.plain)
            .disabled(repository.isLoadingOlder)
            .accessibilityIdentifier("chat-load-earlier")
          }

          if repository.timeline.count > 1 {
            LazyVStack(alignment: .leading, spacing: JovieSpacing.large) {
              ForEach(repository.timeline.dropLast()) { item in
                messageRow(item)
              }
            }
          }

          ForEach(repository.timeline.suffix(1)) { item in
            messageRow(item)
          }
        }
        // Keyed on `count` only, so this fires when a message is appended --
        // never on in-place streaming text/status mutations of an existing
        // row, which must render without animation.
        .animation(
          MobileChatTranscriptMotion.rowInsertion(reduceMotion: reduceMotion),
          value: repository.timeline.count
        )
        .padding(.horizontal, JovieSpacing.large)
        .padding(.top, JovieSpacing.xLarge)
        .padding(.bottom, JovieSpacing.medium)

        // ponytail: onAppear/onDisappear of this sentinel tracks whether the user is near
        // the bottom without needing coordinate-space math
        Color.clear
          .frame(height: 1)
          .id("chat-bottom")
          .onAppear { isAtBottom = true }
          .onDisappear { isAtBottom = false }
      }
      .accessibilityIdentifier("mobile-chat")
      .defaultScrollAnchor(.bottom)
      .onScrollPhaseChange { _, phase in
        scrollingByHand = phase == .interacting || phase == .decelerating
      }
      .onScrollGeometryChange(for: [Int].self) { geometry in
        [Int(max(0, geometry.contentOffset.y + geometry.contentInsets.top) / 12), Int(geometry.contentSize.height)]
      } action: { old, new in
        // Older rows change the height as they are measured. That isn't a scroll.
        guard old[1] == new[1], scrollingByHand, repository.workspace == .jovie,
              draft.isEmpty, !isComposerFocused else { return }
        compactAsk = new[0] > old[0] && new[0] > 0
      }
      .scrollDismissesKeyboard(.interactively)
      .contentShape(Rectangle())
      .simultaneousGesture(
        TapGesture().onEnded {
          isComposerFocused = false
        }
      )
      .onChange(of: repository.timeline.count) {
        scrollToBottomIfPinned(using: proxy)
      }
      .onChange(of: repository.timeline.last?.status) {
        guard repository.timeline.last?.status == .streaming else { return }
        guard MobileChatKeyboardPolicy.shouldDismissOnStreamingStart(
          userEditedSinceSend: userEditedSinceSend
        ) else { return }
        isComposerFocused = false
      }
      .onChange(of: isComposerFocused) {
        scrollToBottomIfPinned(using: proxy)
      }
      .overlay(alignment: .bottom) {
        if MobileChatScrollPolicy.shouldShowJumpToLatest(isAtBottom: isAtBottom) {
          Button {
            isAtBottom = true
            scrollToBottomIfPinned(using: proxy)
          } label: {
            Image(systemName: "arrow.down")
          }
          .buttonStyle(JovieIconButtonStyle())
          .padding(.bottom, JovieSpacing.medium)
          .transition(.opacity)
          .animation(
            MobileChatTranscriptMotion.jumpToLatest(reduceMotion: reduceMotion),
            value: isAtBottom
          )
          .accessibilityLabel("Scroll to latest message")
          .accessibilityIdentifier("chat-scroll-to-latest")
        }
      }
    }
  }

  private func messageRow(_ item: MobileChatTimelineItem) -> some View {
    MobileChatMessageRow(
      item: item,
      webBaseURL: webBaseURL,
      onRetry: {
        guard let clientTurnId = item.clientTurnId else { return }
        Task { await repository.retry(clientTurnId: clientTurnId) }
      },
      onSubmitPrompt: { prompt in
        Task { await repository.send(text: prompt) }
      },
      onEntityTap: onEntityTap,
      onRecordVideo: onRecordVideo
    )
    #if DEBUG
    .background {
      if let presentationMonitor, item.clientTurnId == repository.measurementTurnID {
        ChatPresentationCheckpoint(monitor: presentationMonitor,
          generation: presentationMonitor.measurement.generation,
          kind: item.role == .user ? .feedback : .reply,
          eligible: item.role == .user || (item.role == .assistant && item.status == .completed && !item.content.isEmpty))
          .allowsHitTesting(false)
          .accessibilityHidden(true)
      }
    }
    #endif
    .transition(.opacity)
  }

  /// One quiet line over the ask box. Being offline is the bar's to say.
  private var lineAboveBar: String? {
    guard !Connectivity.shared.isOffline else { return nil }
    if repository.isOffline, let message = repository.lastErrorMessage { return message }
    return repository.workspace == .jovie && barFixture == nil ? plan?.plan?.fewLeft : nil
  }

  private var composerChrome: some View {
    VStack(spacing: 0) {
      if let line = lineAboveBar {
        Text(line)
          .font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textSecondary)
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, 20)
          .padding(.bottom, JovieSpacing.small)
          .accessibilityIdentifier("chat-line-above-bar")
      }

      if repository.workspace == .ovie {
        composerInput
          .padding(.horizontal, JovieSpacing.large)
          .padding(.bottom, JovieSpacing.medium)
          .background(JovieColor.backgroundBase)
      } else {
        ChatApprovalBar(compact: $compactAsk, resting: draft.isEmpty && !isComposerFocused,
                        fixture: barFixture?.state,
                        billingURL: webBaseURL.appending(path: "app/settings/billing")) {
          composerInput.onAppear {
            if approvals?.asking == true {
              isComposerFocused = true
            }
          }
        }
          .frame(width: barFixture?.width)
          .environment(\.dynamicTypeSize, barFixture?.largest == true ? .accessibility5 : barTextSize)
          .onChange(of: isComposerFocused) {
            if isComposerFocused { compactAsk = false } else { approvals?.finishAsking() }
          }
      }
    }
  }

  private var composerInput: some View {
    ChatComposerView(
      draft: $draft,
      isComposerFocused: $isComposerFocused,
      isSending: repository.isSending,
      isOffline: repository.isOffline,
      workspaceMode: repository.workspace,
      onSend: {
        #if DEBUG
        repository.preparePresentationMeasurement()
        presentationMonitor?.begin()
        #endif
        let subject = repository.workspace == .jovie && approvals?.asking == true ? approvals?.item?.title : nil
        let text = subject.map { "About " + $0 + ": " + draft } ?? draft
        if repository.workspace == .jovie { approvals?.finishAsking() }
        draft = ""
        userEditedSinceSend = false
        isComposerFocused = false
        Task { await repository.send(text: text) }
      },
      onMic: {
        isComposerFocused = false
        voiceCaptureTrigger += 1
      },
      onSelectWorkflow: { action in
        draft = action.prompt
        userEditedSinceSend = true
      },
      onDraftEdited: {
        userEditedSinceSend = true
      }
    )
    #if DEBUG
    .background {
      if let presentationMonitor {
        ChatPresentationCheckpoint(monitor: presentationMonitor,
          generation: presentationMonitor.measurement.generation, kind: .input,
          eligible: true, revision: presentationMonitor.measurement.inputRevision)
          .allowsHitTesting(false)
          .accessibilityHidden(true)
      }
    }
    #endif
  }

  private func scrollToBottomIfPinned(using proxy: ScrollViewProxy) {
    guard MobileChatScrollPolicy.shouldAutoScrollToLatest(isAtBottom: isAtBottom) else { return }
    if let animation = MobileChatTranscriptMotion.jumpToLatest(reduceMotion: reduceMotion) {
      withAnimation(animation) {
        proxy.scrollTo("chat-bottom", anchor: .bottom)
      }
    } else {
      proxy.scrollTo("chat-bottom", anchor: .bottom)
    }
  }

  private var emptyState: some View {
    VStack(spacing: 0) {
      Spacer(minLength: 0)
      VStack(spacing: JovieSpacing.small) {
        MobileChatEmptyGreetingView(greeting: ChatEmptyGreeting.current())
        if repository.workspace == .ovie {
          Text(
            repository.isOffline
              ? "Offline. Drafts stay on this device and cached history remains available."
              : repository.workspace.emptyChatSubtitle
          )
          .font(JovieFont.body(size: 15))
          .foregroundStyle(JovieColor.textTertiary)
          .multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
        }
      }
      .padding(.horizontal, JovieSpacing.xLarge)
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .contentShape(Rectangle())
    .onTapGesture {
      isComposerFocused = false
    }
  }
}
