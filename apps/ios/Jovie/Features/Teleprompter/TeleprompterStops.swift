import SwiftUI

/// Why a take isn't in Work. The first still has its video; the second never
/// got one, so the only way on is to film it again.
enum TeleprompterTakeProblem: Equatable {
  case notSaved
  case notRecorded

  var notice: JovieBarNotice {
    switch self {
    case .notSaved:
      .init(title: "That take didn’t save", fact: "Keep this open and try again", pill: "Try again")
    case .notRecorded:
      .init(title: "That take didn’t record", fact: "Nothing was kept from it", pill: "Film again")
    }
  }
}

/// The camera stays on screen with nothing over it but the way out and the bar.
struct TeleprompterTakeStopped: View {
  let problem: TeleprompterTakeProblem
  let onClose: () -> Void
  let onRetry: () -> Void

  var body: some View {
    VStack(spacing: 0) {
      TeleprompterStopClose(action: onClose)
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .safeAreaInset(edge: .bottom, spacing: 0) {
      JovieBar(state: .notice(problem.notice), primary: onRetry, ask: { EmptyView() })
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("take-stopped")
    }
  }
}

struct TeleprompterCameraOff: View {
  let onClose: () -> Void

  var body: some View {
    VStack(spacing: 0) {
      TeleprompterStopClose(action: onClose)
      ScrollView {
        JovieEmptyState(
          artwork: .lens, title: "Jovie can’t see you",
          detail: "Turn on the camera for Jovie in Settings.",
          action: .settings
        )
        .padding(.horizontal, JovieSpacing.large)
      }
      .scrollBounceBehavior(.basedOnSize)
    }
    .background(JovieColor.backgroundBase.ignoresSafeArea())
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("camera-off")
  }
}

private struct TeleprompterStopClose: View {
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: "xmark")
        .font(.system(size: 18, weight: .medium))
        .foregroundStyle(JovieColor.textPrimary)
        .frame(width: 44, height: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Close capture")
    .accessibilityIdentifier("capture-stop-close")
    .padding(.leading, 6)
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
