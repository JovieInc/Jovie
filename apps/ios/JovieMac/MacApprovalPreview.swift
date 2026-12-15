import AppKit
import Network
import SwiftUI

#if DEBUG
enum MacApprovalNavigationButton: Hashable {
  case previous
  case next
}

extension EnvironmentValues {
  @Entry var observeMacApprovalNavigationFrame: ((MacApprovalNavigationButton, CGRect) -> Void)? = nil
  @Entry var observeMacApprovalCardHeight: ((CGFloat) -> Void)? = nil
}

enum MacApprovalPreviewFixture {
  @MainActor
  static func seeded(_ workspace: MobileWorkspaceMode) -> MacApprovalPreviewState {
    let state = MacApprovalPreviewState(workspace: workspace)
    state.receive(observation(workspace, sequence: 1))
    return state
  }

  static func observation(_ workspace: MobileWorkspaceMode, sequence: Int) -> MacApprovalPreviewObservation {
    let cards: [MacApprovalPreviewCard]
    switch workspace {
    case .ovie:
      cards = [
        .init(id: "operator-home", question: "Keep this Home layout?", recommendation: "Keep the approval preview above the composer.", evidenceRevision: "sample-v1"),
        .init(id: "operator-nav", question: "Use the simpler sidebar?", recommendation: "Keep the pending count on Inbox.", evidenceRevision: nil),
        .init(id: "operator-release", question: "Review the sample release card?", recommendation: "Check the media fallback before release.", evidenceRevision: nil),
        .init(id: "operator-readiness", question: "Review the sample readiness report?", recommendation: "Check the unresolved result.", evidenceRevision: nil),
        .init(id: "operator-search", question: "Keep the keyboard search entry?", recommendation: "Use the visible keyboard shortcut.", evidenceRevision: nil),
        .init(id: "operator-status", question: "Use the compact status row?", recommendation: "Keep the source status beside its value.", evidenceRevision: nil),
        .init(id: "operator-review", question: "Review the sample handoff?", recommendation: "Open details before deciding.", evidenceRevision: nil)
      ]
    case .jovie:
      cards = [
        .init(id: "creator-profile", question: "Keep this draft profile layout?", recommendation: "Review the headline before publishing.", evidenceRevision: "sample-v1")
      ]
    }
    return .init(workspace: workspace, sequence: sequence, pending: cards)
  }
}
#endif

struct MacApprovalPreview: View {
  enum Page: String {
    case home = "Home"
    case inbox = "Inbox"
  }

  private let presentation: MacApprovalPresentation
  private let owner: ObjectIdentifier?

  /// Give each authorized session and workspace its own state instance.
  /// The view keeps its AppKit editor and cache only for that instance.
  init(
    state: MacApprovalPreviewState,
    page: Page = .home,
    readApprovals: @escaping @MainActor (MobileWorkspaceMode) async throws -> MacApprovalPreviewObservation,
    readEvidence: @escaping @MainActor (MacApprovalEvidenceKey) async throws -> Data,
    submitDecision: MacApprovalSubmitDecision? = nil
  ) {
    owner = ObjectIdentifier(state)
    presentation = MacApprovalPresentation(
      state: state, page: page, readApprovals: readApprovals, readEvidence: readEvidence,
      submitDecision: submitDecision
    )
  }

  #if DEBUG
  init(
    state: MacApprovalPreviewState? = nil,
    page: Page = .home,
    evidence: MacApprovalEvidence? = nil,
    readEvidence: @escaping @MainActor (MacApprovalEvidenceKey) async throws -> Data = { _ in
      try MacApprovalEvidenceFixture.png()
    }
  ) {
    owner = nil
    presentation = MacApprovalPresentation(
      state: state, page: page, evidence: evidence, readEvidence: readEvidence
    )
  }
  #endif

  var body: some View {
    presentation.id(owner)
  }
}

private struct MacApprovalPresentation: View {
  typealias Page = MacApprovalPreview.Page

  @Environment(\.scenePhase) private var scenePhase
  @State private var state: MacApprovalPreviewState
  @State private var evidence: MacApprovalEvidence
  @State private var page: Page
  @State private var drafts: [MobileWorkspaceMode: String] = [:]
  private let readApprovals: @MainActor (MobileWorkspaceMode) async throws -> MacApprovalPreviewObservation
  private let readEvidence: @MainActor (MacApprovalEvidenceKey) async throws -> Data
  private let submitDecision: MacApprovalSubmitDecision?
  #if DEBUG
  @Environment(\.observeMacApprovalNavigationFrame) private var observeNavigationFrame
  @Environment(\.observeMacApprovalCardHeight) private var observeCardHeight
  private var showsFixtureControls = false
  #endif

  init(
    state: MacApprovalPreviewState,
    page: Page = .home,
    evidence: MacApprovalEvidence? = nil,
    readApprovals: @escaping @MainActor (MobileWorkspaceMode) async throws -> MacApprovalPreviewObservation,
    readEvidence: @escaping @MainActor (MacApprovalEvidenceKey) async throws -> Data,
    submitDecision: MacApprovalSubmitDecision? = nil
  ) {
    _state = State(initialValue: state)
    _evidence = State(initialValue: evidence ?? MacApprovalEvidence())
    _page = State(initialValue: page)
    self.readApprovals = readApprovals
    self.readEvidence = readEvidence
    self.submitDecision = submitDecision
  }

  #if DEBUG
  init(
    state: MacApprovalPreviewState? = nil,
    page: Page = .home,
    evidence: MacApprovalEvidence? = nil,
    readEvidence: @escaping @MainActor (MacApprovalEvidenceKey) async throws -> Data = { _ in
      try MacApprovalEvidenceFixture.png()
    }
  ) {
    self.init(
      state: state ?? MacApprovalPreviewFixture.seeded(.ovie),
      page: page,
      evidence: evidence,
      readApprovals: { workspace in MacApprovalPreviewFixture.observation(workspace, sequence: 1) },
      readEvidence: readEvidence
    )
    showsFixtureControls = true
  }
  #endif

  var body: some View {
    HStack(spacing: 0) {
      sidebar
      JovieColor.borderSubtle.frame(width: 1)
      VStack(alignment: .leading, spacing: JovieSpacing.large) {
        HStack {
          Text(page.rawValue).font(JovieFont.display(size: 22))
          Spacer()
          #if DEBUG
          if showsFixtureControls {
            Text("Synthetic approval preview")
              .foregroundStyle(JovieColor.textSecondary)
            fixtureControls
          }
          #endif
        }
        HStack {
          Text(state.decisionError ?? (state.isDeciding ? "Recording decision…" : statusText))
          Spacer()
          if state.status == .stale || state.status == .unavailable || state.status == .restricted {
            Button("Retry", action: refreshApprovals)
              .buttonStyle(.plain)
          }
        }
        .font(JovieFont.body(size: 13))
        .foregroundStyle(JovieColor.textSecondary)
        .frame(height: 22)
        if page == .home {
          approvalDetails
            .frame(maxWidth: .infinity)
          VStack(alignment: .leading, spacing: JovieSpacing.small) {
            Text("Local draft")
              .font(JovieFont.body(size: 12))
              .foregroundStyle(JovieColor.textSecondary)
            MacComposerTextView(text: scopedDraft, focusRequest: nil)
              .frame(height: 66)
              .clipShape(RoundedRectangle(cornerRadius: JovieRadius.medium))
              .overlay {
                RoundedRectangle(cornerRadius: JovieRadius.medium)
                  .strokeBorder(JovieColor.borderDefault)
                  .allowsHitTesting(false)
              }
          }
          .frame(maxWidth: 620)
          .frame(maxWidth: .infinity)
          .accessibilityIdentifier("mac-approval-preview-composer")
        } else {
          HStack(alignment: .top, spacing: JovieSpacing.xLarge) {
            ScrollView {
              VStack(alignment: .leading, spacing: 4) {
                ForEach(state.cards) { card in
                  Button {
                    state.select(card.id)
                  } label: {
                    Text(card.question)
                      .padding(9)
                      .frame(maxWidth: .infinity, alignment: .leading)
                      .background(
                        card.id == state.selectedID ? JovieColor.surface2 : Color.clear,
                        in: RoundedRectangle(cornerRadius: JovieRadius.small)
                      )
                  }
                  .buttonStyle(.plain)
                  .disabled(state.isDeciding)
                  .accessibilityAddTraits(card.id == state.selectedID ? .isSelected : [])
                }
              }
            }
            .frame(minWidth: 165, idealWidth: 260, maxWidth: 320)
            approvalDetails
          }
        }
      }
      .padding(JovieSpacing.xLarge)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .background(JovieColor.backgroundBase)
    }
    .frame(minWidth: 640, minHeight: 480)
    .foregroundStyle(JovieColor.textPrimary)
    .onChange(of: scenePhase) { _, phase in
      if phase == .active, state.needsForegroundRefresh() { refreshApprovals() }
    }
    .onAppear {
      #if DEBUG
      if showsFixtureControls { return }
      #endif
      if state.needsForegroundRefresh() { refreshApprovals() }
    }
    .onReceive(NSWorkspace.shared.notificationCenter.publisher(for: NSWorkspace.didWakeNotification)) { _ in
      if state.needsForegroundRefresh() { refreshApprovals() }
    }
    .onDisappear {
      state.cancelRefresh()
      state.cancelDecision()
    }
    .task {
      #if DEBUG
      guard !showsFixtureControls else { return }
      #endif
      await refreshOnReconnect()
    }
    .task(id: evidenceKey) {
      await evidence.display(evidenceKey, read: readEvidence)
    }
  }

  private var evidenceKey: MacApprovalEvidenceKey? {
    guard let card = state.selected, let revision = card.evidenceRevision else { return nil }
    return .init(workspace: state.workspace, cardID: card.id, revision: revision, path: card.evidencePath)
  }

  private var scopedDraft: Binding<String> {
    let workspace = state.workspace
    return Binding(
      get: { drafts[workspace, default: ""] },
      set: { drafts[workspace] = $0 }
    )
  }

  private var sidebar: some View {
    VStack(alignment: .leading, spacing: JovieSpacing.medium) {
      #if DEBUG
      if showsFixtureControls {
        Picker("Workspace", selection: Binding(
          get: { state.workspace },
          set: { workspace in
            guard workspace != state.workspace else { return }
            state.cancelRefresh()
            evidence.clear()
            state = MacApprovalPreviewFixture.seeded(workspace)
          }
        )) {
          ForEach(MobileWorkspaceMode.allCases, id: \.self) { workspace in
            Text(workspace.displayName).tag(workspace)
          }
        }
        .labelsHidden()
      }
      #endif
      sidebarButton(.home)
      sidebarButton(.inbox, count: state.pendingCount)
      Spacer()
    }
    .padding(JovieSpacing.large)
    .frame(width: 176)
    .background(JovieColor.surface0)
  }

  private func sidebarButton(_ destination: Page, count: Int? = nil) -> some View {
    Button {
      page = destination
    } label: {
      HStack {
        Text(destination.rawValue)
        Spacer()
        if let count, count > 0 {
          Text(count, format: .number).monospacedDigit()
        }
      }
      .padding(8)
      .background(
        page == destination ? JovieColor.surface2 : Color.clear,
        in: RoundedRectangle(cornerRadius: JovieRadius.small)
      )
    }
    .buttonStyle(.plain)
    .accessibilityValue(count.map { "\($0) pending" } ?? "")
    .accessibilityAddTraits(page == destination ? .isSelected : [])
  }

  private var approvalDetails: some View {
    VStack(alignment: .leading, spacing: JovieSpacing.small) {
      if let card = state.selected {
        approvalNavigation.padding(.horizontal, JovieSpacing.large)
        ScrollView { approvalCard(card) }
      }
    }
    .frame(maxWidth: 620, maxHeight: .infinity, alignment: .topLeading)
  }

  private var approvalNavigation: some View {
    HStack(spacing: JovieSpacing.small) {
      Button("Previous approval", systemImage: "chevron.left") { state.move(by: -1) }
        .labelStyle(.iconOnly)
        .disabled(!state.canMovePrevious)
      #if DEBUG
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame in
          observeNavigationFrame?(.previous, frame)
        }
      #endif
      Button("Next approval", systemImage: "chevron.right") { state.move(by: 1) }
        .labelStyle(.iconOnly)
        .disabled(!state.canMoveNext)
      #if DEBUG
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame in
          observeNavigationFrame?(.next, frame)
        }
      #endif
      Text("\((state.selectedIndex ?? 0) + 1) of \(state.cards.count)")
        .monospacedDigit()
    }
  }

  private func approvalCard(_ card: MacApprovalPreviewCard) -> some View {
    VStack(alignment: .leading, spacing: JovieSpacing.large) {
      if let evidenceKey {
        MacApprovalEvidenceSlot(key: evidenceKey, evidence: evidence)
      }
      Text(card.question).font(JovieFont.display(size: 22))
      Text(card.recommendation).foregroundStyle(JovieColor.textSecondary)
      approvalDecisionButtons(for: card)
    }
    .padding(JovieSpacing.large)
    .frame(maxWidth: .infinity, alignment: .topLeading)
    .background(JovieColor.surface1, in: RoundedRectangle(cornerRadius: JovieRadius.medium))
    #if DEBUG
    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height in
      observeCardHeight?(height)
    }
    #endif
    .focusable(state.selected != nil)
    .onKeyPress(.leftArrow) {
      guard state.canMovePrevious else { return .ignored }
      state.move(by: -1)
      return .handled
    }
    .onKeyPress(.rightArrow) {
      guard state.canMoveNext else { return .ignored }
      state.move(by: 1)
      return .handled
    }
    .gesture(
      DragGesture(minimumDistance: 48).onEnded { value in
        guard abs(value.translation.width) > abs(value.translation.height) else { return }
        state.move(by: value.translation.width < 0 ? 1 : -1)
      },
      including: page == .inbox ? .gesture : .none
    )
  }

  @ViewBuilder
  private func approvalDecisionButtons(for card: MacApprovalPreviewCard) -> some View {
    if let submitDecision, !card.availableDecisions.isEmpty {
      HStack {
        ForEach([MacApprovalDecision.reject, .approve], id: \.self) { decision in
          if card.availableDecisions.contains(decision) {
            Button(decision == .approve ? "Approve" : "Reject") {
              state.decide(decision, for: card, using: submitDecision)
            }
            .disabled(state.isDeciding || state.status != .current)
          }
        }
      }
      .frame(maxWidth: .infinity, alignment: .trailing)
    }
    #if DEBUG
    if showsFixtureControls {
      HStack {
        Button("Reject") {}
          .disabled(true)
          .accessibilityHint("Decisions are unavailable in the fixture.")
        Button("Approve") {}
          .disabled(true)
          .accessibilityHint("Decisions are unavailable in the fixture.")
      }
      .frame(maxWidth: .infinity, alignment: .trailing)
    }
    #endif
  }

  private var statusText: String {
    switch state.status {
    case .loading: "Loading approvals"
    case .current: state.cards.isEmpty ? "No pending approvals" : "\(state.cards.count) pending"
    case .refreshing: state.cards.isEmpty ? "No pending approvals" : "\(state.cards.count) pending"
    case .stale: "Showing last loaded approvals"
    case .unavailable: "Approvals unavailable"
    case .restricted: "Access to approvals is restricted"
    }
  }

  private func refreshOnReconnect() async {
    let monitor = NWPathMonitor()
    let statuses = AsyncStream<Bool>(bufferingPolicy: .bufferingNewest(1)) { continuation in
      monitor.pathUpdateHandler = { continuation.yield($0.status == .satisfied) }
      continuation.onTermination = { _ in monitor.cancel() }
      monitor.start(queue: .global(qos: .utility))
    }
    var wasOffline = false
    for await connected in statuses {
      if wasOffline && connected { refreshApprovals() }
      wasOffline = !connected
    }
  }

  private func refreshApprovals() {
    #if DEBUG
    if showsFixtureControls {
      let current = state.observation
      state.refresh { workspace in
        current ?? MacApprovalPreviewFixture.observation(workspace, sequence: 1)
      }
      return
    }
    #endif
    state.refresh(using: readApprovals)
  }

  #if DEBUG
  private var fixtureControls: some View {
    Menu("Fixture") {
      Button("Refresh sample approvals") { refreshApprovals() }
      Button("Begin refresh") { state.beginRefresh() }
      Button("Simulate unavailable") { state.failRefresh() }
      Button("Load sample approvals") {
        state.receive(MacApprovalPreviewFixture.observation(state.workspace, sequence: nextSequence))
      }
      Button("Resolve selected in fixture") {
        let remaining = state.cards.filter { $0.id != state.selectedID }
        state.receive(.init(workspace: state.workspace, sequence: nextSequence, pending: remaining))
      }
      .disabled(state.selected == nil)
      Button("Show empty queue") {
        state.receive(.init(workspace: state.workspace, sequence: nextSequence, pending: []))
      }
      Button("Reopen without cached approvals") {
        state.cancelRefresh()
        state = MacApprovalPreviewState(workspace: state.workspace)
      }
    }
  }

  private var nextSequence: Int { (state.observation?.sequence ?? 0) + 1 }
  #endif
}
