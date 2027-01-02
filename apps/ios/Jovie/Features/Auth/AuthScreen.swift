import JovieKit
import SwiftUI

struct AuthScreen: View {
  let isMock: Bool
  let isSignInUnavailable: Bool
  let errorMessage: String?
  let authCoordinator: MobileAuthCoordinator
  @State private var hasAppeared = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// Staggered first-appearance entrance: logo -> tagline -> button, 50ms
  /// apart (within the 30-80ms stagger band, .claude/rules/motion.md section 4).
  private static let entranceStagger: Double = 0.05
  private static let entranceOffset: CGFloat = 8

  var body: some View {
    ZStack {
      JovieColor.backgroundBase.ignoresSafeArea()

      VStack(spacing: 0) {
        Spacer(minLength: 96)

        VStack(spacing: JovieSpacing.xxLarge) {
          VStack(spacing: JovieSpacing.medium) {
            JovieLogoMark(size: 76)
              .accessibilityIdentifier("auth-jovie-logo")
              .authEntrance(
                hasAppeared: hasAppeared,
                reduceMotion: reduceMotion,
                delay: 0,
                offset: Self.entranceOffset
              )

            Text("Your Music, One Link")
              .font(JovieFont.body(size: 14, weight: .medium))
              .foregroundStyle(JovieColor.textTertiary)
              .accessibilityIdentifier("auth-tagline")
              .authEntrance(
                hasAppeared: hasAppeared,
                reduceMotion: reduceMotion,
                delay: Self.entranceStagger,
                offset: Self.entranceOffset
              )
          }

          BrowserAuthActions(
            isOpening: authCoordinator.isOpening,
            isDisabled: isSignInUnavailable,
            errorMessage: errorMessage,
            action: startBrowserAuth
          )
          .authEntrance(
            hasAppeared: hasAppeared,
            reduceMotion: reduceMotion,
            delay: Self.entranceStagger * 2,
            offset: Self.entranceOffset
          )
        }
        .frame(maxWidth: 430)
        .padding(.horizontal, JovieSpacing.xLarge)

        Spacer(minLength: 96)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .accessibilityIdentifier("auth-screen")
    .onAppear {
      guard !hasAppeared else { return }
      hasAppeared = true
    }
  }

  private func startBrowserAuth() {
    authCoordinator.startBrowserAuth(isMock: isMock)
  }
}

private struct BrowserAuthActions: View {
  let isOpening: Bool
  let isDisabled: Bool
  let errorMessage: String?
  let action: () -> Void

  var body: some View {
    VStack(spacing: JovieSpacing.large) {
      ContinueInBrowserButton(
        isOpening: isOpening,
        isDisabled: isDisabled,
        hasRecoveryMessage: errorMessage != nil,
        action: action
      )

      AuthErrorText(message: errorMessage)
    }
    .frame(maxWidth: .infinity)
  }
}

private struct ContinueInBrowserButton: View {
  let isOpening: Bool
  let isDisabled: Bool
  let hasRecoveryMessage: Bool
  let action: () -> Void

  private static var minimumHitTargetPadding: CGFloat {
    max((JovieActionButtonMetrics.hitTarget - JovieActionButtonMetrics.height) / 2, 0)
  }

  var body: some View {
    Button(action: action) {
      HStack(spacing: JovieSpacing.small) {
        if isOpening, !isDisabled {
          ProgressView()
            .controlSize(.small)
            .tint(JovieColor.backgroundBase)
        }

        Text(buttonTitle)
          .lineLimit(nil)
          .multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
      }
      .font(JovieFont.body(size: 16, weight: .semibold))
      .foregroundStyle(isDisabled ? JovieColor.textSecondary : JovieColor.backgroundBase)
      .padding(.horizontal, JovieSpacing.xLarge)
      .padding(.vertical, JovieSpacing.xSmall)
      .frame(maxWidth: .infinity, minHeight: JovieActionButtonMetrics.height)
      .background(
        Capsule(style: .continuous)
          .fill(isDisabled ? JovieColor.surface2 : Color.white)
      )
      .padding(.vertical, Self.minimumHitTargetPadding)
      .contentShape(Rectangle())
    }
    .disabled(mobileAuthButtonIsDisabled(isDisabled: isDisabled, isOpening: isOpening))
    .buttonStyle(.plain)
    .accessibilityIdentifier("auth-continue-browser-button")
  }

  private var buttonTitle: String {
    mobileAuthButtonTitle(
      isOpening: isOpening,
      isDisabled: isDisabled,
      hasRecoveryMessage: hasRecoveryMessage
    )
  }
}

func mobileAuthButtonTitle(
  isOpening: Bool,
  isDisabled: Bool,
  hasRecoveryMessage: Bool
) -> String {
  if isDisabled {
    return "Sign-in Unavailable"
  }

  if isOpening {
    return "Opening Browser..."
  }

  return hasRecoveryMessage ? "Sign In Again" : "Continue to Jovie"
}


func mobileAuthButtonIsDisabled(isDisabled: Bool, isOpening: Bool) -> Bool {
  isDisabled || isOpening
}

private struct AuthErrorText: View {
  let message: String?

  var body: some View {
    Text(message ?? " ")
      .font(JovieFont.body(size: 13, weight: .medium))
      .foregroundStyle(JovieColor.errorText)
      .multilineTextAlignment(.center)
      .fixedSize(horizontal: false, vertical: true)
      .frame(minHeight: 36)
      .frame(maxWidth: .infinity)
      .accessibilityHidden(message == nil)
  }
}

/// Staged first-appearance entrance: opacity 0->1 + translateY <=8pt->0 on
/// ease-out. Reduce Motion drops the offset and animates opacity only
/// (.claude/rules/motion.md section 6). Opacity/offset never affect layout,
/// so this cannot introduce layout shift.
private struct AuthEntranceModifier: ViewModifier {
  let hasAppeared: Bool
  let reduceMotion: Bool
  let delay: Double
  let offset: CGFloat

  func body(content: Content) -> some View {
    content
      .opacity(hasAppeared ? 1 : 0)
      .offset(y: reduceMotion ? 0 : (hasAppeared ? 0 : offset))
      .animation(JovieMotion.easeOut().delay(delay), value: hasAppeared)
  }
}

private extension View {
  func authEntrance(hasAppeared: Bool, reduceMotion: Bool, delay: Double, offset: CGFloat) -> some View {
    modifier(AuthEntranceModifier(hasAppeared: hasAppeared, reduceMotion: reduceMotion, delay: delay, offset: offset))
  }
}

/// Jovie's brand for the shared login. The photo slot stays empty until the
/// final photo is approved; the PR that adds it also makes this the live screen.
enum JovieLogin {
  static let brand = brand(photo: nil)

  static func brand(photo: Image?) -> LoginBrand {
    LoginBrand(
      name: "Jovie",
      photo: photo,
      methods: [.google, .apple, .email],
      termsURL: URL(string: "https://jov.ie/legal/terms")!,
      privacyURL: URL(string: "https://jov.ie/legal/privacy")!,
      supportURL: URL(string: "https://jov.ie/support")!,
      fontName: "Inter Variable"
    )
  }

  static func status(
    isSignInUnavailable: Bool,
    isOpening: Bool,
    errorMessage: String?
  ) -> LoginStatus {
    if isSignInUnavailable {
      return .unavailable("Sign-in is unavailable. Install the latest build.")
    }
    if isOpening {
      return .opening("Opening Browser...")
    }
    return errorMessage.map(LoginStatus.failed) ?? .ready
  }
}

/// Takes the same inputs as `AuthScreen`, so it can replace it in `RootView`.
struct JovieLoginScreen: View {
  let isMock: Bool
  let isSignInUnavailable: Bool
  let errorMessage: String?
  let authCoordinator: MobileAuthCoordinator

  var body: some View {
    PhotoLoginScreen(
      brand: JovieLogin.brand,
      status: JovieLogin.status(
        isSignInUnavailable: isSignInUnavailable,
        isOpening: authCoordinator.isOpening,
        errorMessage: errorMessage
      )
    ) { request in
      authCoordinator.startBrowserAuth(isMock: isMock, request: request)
    }
  }
}
