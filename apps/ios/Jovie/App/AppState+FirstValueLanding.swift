import Foundation

extension AppState {
#if os(iOS)
  /// Resolves the ready-shell landing tab once per ready entry.
  /// - Parameter markIdentityFirstValue: only when a loaded ready profile is
  ///   shown — speculative loading shells must not consume the first-value bit.
  func lockReadyShellInitialTab(markIdentityFirstValue: Bool) {
    let presented = FirstValueLandingPolicy.hasPresentedIdentityFirstValue(
      userID: activeUserID
    )
    let tab = FirstValueLandingPolicy.readyInitialTab(
      launchMode: launchMode,
      hasPresentedIdentityFirstValue: presented
    )
    readyShellInitialTab = tab
    if markIdentityFirstValue {
      markIdentityFirstValueIfLanded()
    }
  }

  func markIdentityFirstValueIfLanded() {
    guard launchMode == .live, readyShellInitialTab == .profile else { return }
    guard !FirstValueLandingPolicy.hasPresentedIdentityFirstValue(userID: activeUserID) else {
      return
    }
    FirstValueLandingPolicy.markIdentityFirstValuePresented(userID: activeUserID)
    PostIdentityChatMeasurement.noteIdentityFirstValueSeen(
      userID: activeUserID,
      launchMode: launchMode
    )
  }

#endif

  func applyLoadedReadyProfile(_ response: MobileMeResponse) {
#if os(iOS)
    let enteringReady = route != .ready
#endif
    route = .ready
    dashboardState = .loaded(response)
#if os(iOS)
    if enteringReady {
      lockReadyShellInitialTab(markIdentityFirstValue: true)
    } else {
      markIdentityFirstValueIfLanded()
    }
#endif
  }

  func enterSpeculativeReadyShell(dashboardState newState: DashboardLoadState, isOffline offline: Bool) {
#if os(iOS)
    let enteringReady = route != .ready
#endif
    route = .ready
    dashboardState = newState
    isOffline = offline
#if os(iOS)
    if enteringReady {
      lockReadyShellInitialTab(markIdentityFirstValue: false)
    }
#endif
  }

  /// Deterministic UI fixtures keep LaunchMode defaults; never consume the
  /// live first-value bit from harness accounts.
  func lockReadyShellIfCurrentlyReadyForFixtures() {
#if os(iOS)
    guard route == .ready else { return }
    lockReadyShellInitialTab(markIdentityFirstValue: false)
#endif
  }
}
