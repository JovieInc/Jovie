import SwiftUI

struct MacLiveApprovalRoot: View {
  @State private var appState: AppState
  @State private var auth: MobileAuthCoordinator

  init(environment: MacNativeEnvironment) {
    let configuration = environment.configuration
    let apiClient = APIClient(baseURL: configuration.apiBaseURL, tokenProvider: NativeSessionTokenProvider())
    let appState = AppState(
      configuration: configuration, launchMode: .live,
      repository: MeRepository(apiClient: apiClient, cache: MeCache(defaults: NativeAuthPlatform.defaults)),
      brightnessManager: MacScreenBrightnessManager(),
      audienceHighlightsCache: AudienceHighlightsCache(defaults: NativeAuthPlatform.defaults),
      actionLoopCache: ActionLoopCache(defaults: NativeAuthPlatform.defaults)
    )
    _appState = State(initialValue: appState)
    _auth = State(initialValue: MobileAuthCoordinator(appState: appState))
  }

  var body: some View {
    Group {
      switch appState.route {
      case .launching:
        status("Opening Jovie") { ProgressView().controlSize(.small) }
      case .signedOut:
        status("Sign in to Jovie") {
          MacBrowserSignInControls(
            isWaitingForBrowser: auth.isOpening,
            error: auth.authErrorMessage,
            onContinue: { auth.startBrowserAuth(isMock: false) },
            onCancel: { auth.cancelCurrentAuth() }
          )
        }
      case .needsOnboarding, .waitlistPending:
        status(appState.route == .needsOnboarding ? "Complete your profile" : "Your access is pending") {
          Link("Continue on the web", destination: appState.configuration.webBaseURL.appending(path: "/app"))
          Button("Check status") { Task { await appState.retry() } }
          Button("Use a different account", action: signOut)
        }
      case .ready:
        ready
      }
    }
    .foregroundStyle(JovieColor.textPrimary)
    .background(JovieColor.backgroundBase)
    .onOpenURL { url in
      guard MobileAuthReturnParser.isCodeCallback(url)
        || MobileAuthReturnParser.parseProviderError(url) != nil else { return }
      MobileAuthCallbackURLInbox.shared.enqueue(url)
    }
    .onReceive(NotificationCenter.default.publisher(for: .jovieAuthCallbackURL)) { _ in
      if appState.didInitializeAuth { auth.drainPendingAuthCallbackURLs() }
    }
    .task {
      guard !appState.didInitializeAuth else { return }
      await appState.completeLaunch()
      let restored = await Task.detached(priority: .userInitiated) {
        NativeSessionTokenStore.load()?.userID
      }.value
      auth.drainPendingAuthCallbackURLs()
      await appState.handleSignedInUserChange(restored)
    }
  }

  @ViewBuilder
  private var ready: some View {
    switch appState.dashboardState {
    case let .loaded(profile):
      if let userID = appState.activeUserID, let ownership = appState.activeSessionOwnership {
        MacApprovalWorkspace(
          client: .init(baseURL: appState.configuration.apiBaseURL, userID: userID, ownership: ownership),
          canAccessOperator: profile.appShell.canAccessOvie, onSignOut: signOut,
          onExpiry: { receipt in await appState.handleExpiredSession(receipt) }
        )
        .id(ownership)
      }
    case let .error(message):
      status(message) { Button("Retry") { Task { await appState.retry() } } }
    case .idle, .loading:
      status("Loading your account") { ProgressView().controlSize(.small) }
    }
  }

  private func status<Content: View>(
    _ title: String, @ViewBuilder content: () -> Content
  ) -> some View {
    VStack(spacing: JovieSpacing.medium) {
      Text(title).font(JovieFont.display(size: 24))
      content()
    }
    .padding(JovieSpacing.xxLarge)
    .frame(minWidth: 640, maxWidth: .infinity, minHeight: 420, maxHeight: .infinity)
  }

  private func signOut() {
    auth.cancelCurrentAuth()
    Task { _ = await appState.signOut() }
  }
}

struct MacBrowserSignInControls: View {
  let isWaitingForBrowser: Bool
  let error: String?
  let onContinue: () -> Void
  let onCancel: () -> Void

  private var showsMessage: Bool { isWaitingForBrowser || error != nil }

  var body: some View {
    VStack(spacing: JovieSpacing.medium) {
      Button("Continue in Browser", action: onContinue)
        .buttonStyle(.borderedProminent)
        .disabled(isWaitingForBrowser)

      Text(error ?? "Complete sign-in in your browser, or cancel to try again.")
        .foregroundStyle(JovieColor.textSecondary)
        .multilineTextAlignment(.center)
        .lineLimit(2, reservesSpace: true)
        .frame(width: 320)
        .opacity(showsMessage ? 1 : 0)
        .accessibilityHidden(!showsMessage)

      Button("Cancel Sign-In", action: onCancel)
        .keyboardShortcut(.cancelAction)
        .disabled(!isWaitingForBrowser)
        .opacity(isWaitingForBrowser ? 1 : 0)
        .accessibilityHidden(!isWaitingForBrowser)
    }
  }
}

private struct MacApprovalWorkspace: View {
  @State private var workspace = MobileWorkspaceMode.jovie
  @State private var jovie = MacApprovalPreviewState(workspace: .jovie)
  @State private var ovie = MacApprovalPreviewState(workspace: .ovie)
  let client: MacApprovalsClient
  let canAccessOperator: Bool
  let onSignOut: () -> Void
  let onExpiry: @MainActor (NativeSessionExpiryReceipt) async -> Void

  private var active: MacApprovalPreviewState {
    canAccessOperator && workspace == .ovie ? ovie : jovie
  }

  var body: some View {
    MacApprovalPreview(
      state: active,
      readApprovals: { requested in
        let sequence = (active.observation?.sequence ?? 0) + 1
        do {
          return try await client.approvals(workspace: requested, sequence: sequence)
        } catch NativeSessionRequestError.expired(let receipt) {
          await onExpiry(receipt)
          throw NativeSessionRequestError.expired(receipt)
        }
      },
      readEvidence: { key in
        do {
          return try await client.evidence(for: key)
        } catch NativeSessionRequestError.expired(let receipt) {
          await onExpiry(receipt)
          throw NativeSessionRequestError.expired(receipt)
        }
      },
      submitDecision: { request in
        do {
          return try await client.decide(request)
        } catch NativeSessionRequestError.expired(let receipt) {
          await onExpiry(receipt)
          throw NativeSessionRequestError.expired(receipt)
        }
      }
    )
    .toolbar {
      if canAccessOperator {
        Picker("Workspace", selection: $workspace) {
          Text("Jovie").tag(MobileWorkspaceMode.jovie)
          Text("Operator").tag(MobileWorkspaceMode.ovie)
        }
        .pickerStyle(.menu)
      }
      Button("Sign Out", systemImage: "rectangle.portrait.and.arrow.right", action: onSignOut)
    }
    .onChange(of: canAccessOperator) { _, allowed in
      guard !allowed else { return }
      workspace = .jovie
      ovie.cancelRefresh()
      ovie.cancelDecision()
      ovie = MacApprovalPreviewState(workspace: .ovie)
    }
  }
}
