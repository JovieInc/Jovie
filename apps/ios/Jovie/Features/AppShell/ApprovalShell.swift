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

  func body(content: Content) -> some View {
    content
      .environment(store)
      .onDisappear { store.disconnect() }
      .task(id: identity) {
        guard !Task.isCancelled else { return }
        store.disconnect()
        guard identity?.workspace != .ovie else { return }
        if let fixture = LaunchFixtures.approvalQueue(for: mode) {
          await store.connect(fixture)
        } else if mode.usesLiveAuth, let identity, let ownership = identity.ownership {
          await store.connect(.live(base: base, userID: identity.userID, ownership: ownership))
        }
      }
      .onChange(of: phase) { _, newPhase in
        if newPhase == .background { store.enterBackground() }
        if newPhase == .active && (store.needsRefresh || store.item == nil) {
          Task { await store.refresh() }
        }
      }

  }
}

extension PhoneApprovalClient {
  static func live(base: URL, userID: String, ownership: NativeSessionOwnership) -> Self {
    let configuration = URLSessionConfiguration.jovieMobile
    configuration.httpShouldSetCookies = false
    configuration.urlCache = nil
    let session = URLSession(configuration: configuration)
    return Self(base: base) { request in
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
