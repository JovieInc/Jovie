import Foundation
import LocalAuthentication
import SwiftUI

enum BiometricLockSettings {
  static let enabledStorageKey = "ie.jov.Jovie.biometricLockEnabled"
  static let isEnabledByDefault = true
  static let backgroundTimeout: TimeInterval = 60
}

enum BiometricLockEvent: Equatable {
  case coldLaunch
  case foregrounded(backgroundDuration: TimeInterval)
}

enum BiometricLockPolicy {
  static func shouldRequireUnlock(
    isEnabled: Bool,
    hasSession: Bool,
    event: BiometricLockEvent,
    backgroundTimeout: TimeInterval = BiometricLockSettings.backgroundTimeout
  ) -> Bool {
    guard isEnabled, hasSession else { return false }

    switch event {
    case .coldLaunch:
      return true
    case let .foregrounded(backgroundDuration):
      return backgroundDuration >= backgroundTimeout
    }
  }
}

enum BiometricLockState: Equatable {
  case resolvingSession
  case unlocked
  case locked(message: String?)
  case authenticating

  var requiresUnlock: Bool {
    switch self {
    case .locked, .authenticating:
      return true
    case .resolvingSession, .unlocked:
      return false
    }
  }

  var message: String? {
    guard case let .locked(message) = self else { return nil }
    return message
  }
}

enum DeviceOwnerAuthenticationResult: Equatable {
  case authenticated
  case cancelled
  case unavailable
  case failed
}

struct LocalDeviceOwnerAuthenticator {
  func authenticate(reason: String) async -> DeviceOwnerAuthenticationResult {
    let context = LAContext()
    context.localizedCancelTitle = "Cancel"
    context.localizedFallbackTitle = "Use Passcode"

    var evaluationError: NSError?
    guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &evaluationError) else {
      return .unavailable
    }

    do {
      let didAuthenticate = try await context.evaluatePolicy(
        .deviceOwnerAuthentication,
        localizedReason: reason
      )
      return didAuthenticate ? .authenticated : .failed
    } catch let error as LAError {
      switch error.code {
      case .appCancel, .systemCancel, .userCancel:
        return .cancelled
      default:
        return .failed
      }
    } catch {
      return .failed
    }
  }
}

enum BiometricLockLayout {
  static let reservedStatusMinHeight: CGFloat = 44
  static let reservedActionMinHeight: CGFloat = 48
}

struct BiometricLockView: View {
  let state: BiometricLockState
  let onAuthenticate: @MainActor () async -> Void
  let onLogout: @MainActor () async -> Void

  @State private var didRequestInitialAuthentication = false
  @State private var isLoggingOut = false

  var body: some View {
    ZStack {
      JovieColor.backgroundBase.ignoresSafeArea()

      GeometryReader { proxy in
        ScrollView {
          JovieEmptyState(
            artwork: .lock, title: "Locked",
            detail: state.message ?? "Use Face ID or your passcode.",
            action: .init(label: "Unlock", id: "biometric-unlock") {
              Task { await onAuthenticate() }
            },
            footer: .init(label: "Log out", id: "biometric-logout") {
              guard !isLoggingOut else { return }
              isLoggingOut = true
              Task {
                await onLogout()
                isLoggingOut = false
              }
            },
            busy: state == .authenticating
          )
          .disabled(isLoggingOut || state == .authenticating)
          .padding(.horizontal, JovieSpacing.large)
          .frame(minHeight: proxy.size.height)
        }
        .scrollBounceBehavior(.basedOnSize)
      }
    }
    .accessibilityIdentifier("biometric-lock")
    .task {
      guard !didRequestInitialAuthentication, LaunchFixtures.overlay != .locked else { return }
      didRequestInitialAuthentication = true
      await onAuthenticate()
    }
  }

}

struct BiometricPrivacyShieldView: View {
  var body: some View {
    ZStack {
      JovieColor.backgroundBase.ignoresSafeArea()

      VStack(spacing: JovieSpacing.medium) {
        Image(systemName: "lock.fill")
          .font(.system(size: 32, weight: .semibold))
          .foregroundStyle(JovieColor.textPrimary)
          .accessibilityHidden(true)

        Text("Jovie is locked")
          .font(JovieFont.body(size: 16, weight: .semibold))
          .foregroundStyle(JovieColor.textPrimary)
      }
    }
    .accessibilityIdentifier("biometric-privacy-shield")
  }
}
