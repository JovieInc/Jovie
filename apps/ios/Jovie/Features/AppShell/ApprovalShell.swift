import SwiftUI
import UIKit

/// Attached to the signed-in shell, outside its tab selection and Chat.
struct ApprovalShell: ViewModifier {
  let identity: NativeChatIdentity?
  let base: URL
  let mode: LaunchMode
  @Environment(\.scenePhase) private var phase
  @State private var store = ApprovalStore(background: { expire in
    let token = UIApplication.shared.beginBackgroundTask(withName: "Approval") {
      MainActor.assumeIsolated { expire() }
    }
    guard token != .invalid else { return nil }
    return { UIApplication.shared.endBackgroundTask(token) }
  })
  @State private var plan = LaunchFixtures.planStore()

  func body(content: Content) -> some View {
    content
      .environment(store)
      .environment(plan)
      .onDisappear {
        store.disconnect()
        plan.disconnect()
      }
      .task(id: identity) {
        guard !Task.isCancelled else { return }
        store.disconnect()
        plan.disconnect()
        if let fixture = LaunchFixtures.plan(for: mode) {
          await plan.connect { fixture }
        }
        let live: (@Sendable (URLRequest) async throws -> (Data, Int))? = mode.usesLiveAuth ? identity.flatMap { login in
          login.ownership.map { PhoneApprovalClient.transport(userID: login.userID, ownership: $0) }
        } : nil
        if let live {
          Task { await plan.connect(MobilePlan.reader(base: base, send: live)) }
        }
        guard identity?.workspace != .ovie else { return }
        if let fixture = LaunchFixtures.approvalQueue(for: mode) {
          await store.connect(fixture)
        } else if let live {
          await store.connect(PhoneApprovalClient(base: base, send: live))
        }
      }
      .onChange(of: phase) { _, newPhase in
        if newPhase == .background { store.enterBackground() }
        if newPhase == .active { Task { await plan.refresh() } }
        if newPhase == .active && (store.needsRefresh || store.item == nil) {
          Task { await store.refresh() }
        }
      }

  }
}

extension PhoneApprovalClient {
  /// One login's private session. It never keeps cookies or saved answers.
  static func transport(
    userID: String, ownership: NativeSessionOwnership
  ) -> @Sendable (URLRequest) async throws -> (Data, Int) {
    let configuration = URLSessionConfiguration.jovieMobile
    configuration.httpShouldSetCookies = false
    configuration.urlCache = nil
    let session = URLSession(configuration: configuration)
    return { request in
      var authorized = request
      let auth = try NativeSessionTokenStore.ownedRequestAuthorization(ifOwnedBy: ownership, for: userID)
      authorized.setValue("Bearer " + auth.bearerToken, forHTTPHeaderField: "Authorization")
      try Task.checkCancellation()
      let (data, response) = try await session.data(for: authorized)
      guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
      _ = try NativeSessionTokenStore.ownedRequestAuthorization(ifOwnedBy: ownership, for: userID)
      NativeSessionTokenStore.refresh(from: http, authorizedBy: auth)
      return (data, http.statusCode)
    }
  }
}
