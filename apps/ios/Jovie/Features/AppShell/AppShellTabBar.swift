import SwiftUI
import UIKit

/// UIKit's scroll view pans can recognize alongside this directional recognizer.
struct AppShellRailPan: UIGestureRecognizerRepresentable {
  let canStart: (CGPoint, CGSize) -> Bool
  let onProgress: (CGFloat) -> Void
  let onFinish: (CGSize, CGFloat) -> Void
  let onCancel: () -> Void

  func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator {
    Coordinator(converter: converter, canStart: canStart)
  }

  func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
    let pan = UIPanGestureRecognizer()
    pan.maximumNumberOfTouches = 1
    pan.cancelsTouchesInView = false
    pan.delegate = context.coordinator
    return pan
  }

  func updateUIGestureRecognizer(_ recognizer: UIPanGestureRecognizer, context: Context) {
    context.coordinator.canStart = canStart
  }

  func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context: Context) {
    let delta = recognizer.translation(in: recognizer.view)
    switch recognizer.state {
    case .began, .changed:
      onProgress(delta.x)
    case .ended:
      let velocity = recognizer.velocity(in: recognizer.view)
      onFinish(CGSize(width: delta.x, height: delta.y), delta.x + velocity.x * 0.2)
    case .cancelled, .failed:
      onCancel()
    default:
      break
    }
  }

  final class Coordinator: NSObject, UIGestureRecognizerDelegate {
    let converter: CoordinateSpaceConverter
    var canStart: (CGPoint, CGSize) -> Bool

    init(converter: CoordinateSpaceConverter, canStart: @escaping (CGPoint, CGSize) -> Bool) {
      self.converter = converter
      self.canStart = canStart
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
      guard let pan = gestureRecognizer as? UIPanGestureRecognizer else { return false }
      let location = converter.location(in: .named("app-shell"))
      let delta = pan.translation(in: pan.view)
      let velocity = pan.velocity(in: pan.view)
      let start = CGPoint(x: location.x - delta.x, y: location.y - delta.y)
      return canStart(start, CGSize(width: velocity.x, height: velocity.y))
    }

    func gestureRecognizer(
      _ gestureRecognizer: UIGestureRecognizer,
      shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
      otherGestureRecognizer.view is UIScrollView
    }
  }
}

struct AppShellRailSwipeExclusionFramesKey: PreferenceKey {
  static var defaultValue: [CGRect] = []

  static func reduce(value: inout [CGRect], nextValue: () -> [CGRect]) {
    value.append(contentsOf: nextValue())
  }
}

@MainActor
final class AppShellRailSwipeExclusionStore {
  var frames: [CGRect] = []
  var detailFrames: [CGRect] = []
}

extension View {
  func appShellRailSwipeExcluded() -> some View {
    background {
      GeometryReader { proxy in
        Color.clear.preference(
          key: AppShellRailSwipeExclusionFramesKey.self,
          value: [proxy.frame(in: .named("app-shell"))]
        )
      }
    }
  }
}

/// Horizontal pans open or dismiss panes without switching surfaces.
enum AppShellGesturePolicy {
  static let openDistance: CGFloat = 72
  static let openPredicted: CGFloat = 120
  static let horizontalDominanceRatio: CGFloat = 1.35

  static func isHorizontalDragIntent(translation: CGSize) -> Bool {
    abs(translation.width) >= 8
      && abs(translation.width) > abs(translation.height) * horizontalDominanceRatio
  }

  static func allowsDrag(translation: CGSize, pane: AppShellOpenPane, navigationDepth: Int) -> Bool {
    guard isHorizontalDragIntent(translation: translation) else { return false }
    switch pane {
    case .none:
      return navigationDepth == 0 || translation.width < 0
    case .sidebar:
      return translation.width < 0
    case .rail:
      return translation.width > 0
    }
  }

  static func reachesSettleThreshold(translationX: CGFloat, predictedX: CGFloat) -> Bool {
    let direction: CGFloat = translationX < 0 ? -1 : 1
    return translationX * direction > openDistance || predictedX * direction > openPredicted
  }

  static func isExcluded(start: CGPoint, frames: [CGRect], pane: AppShellOpenPane) -> Bool {
    pane == .none && frames.contains { $0.contains(start) }
  }

  /// Reduce Motion commits a pane change without showing a partial pane.
  static func showsInteractiveRailProgress(reduceMotion: Bool) -> Bool {
    !reduceMotion
  }

  static func effectiveReduceMotion(environmentValue: Bool, arguments: [String]) -> Bool {
    environmentValue || arguments.contains("-ui-testing-reduce-motion")
  }

  static func shouldSwitchTabFromHorizontalSwipe() -> Bool {
    false
  }

  /// Rail drags must not fight text selection, Talk, or a teleprompter. Reduce
  /// Motion keeps the navigation path available; the shell suppresses offset
  /// animation separately.
  static func allowsEdgeRailDrag(
    reduceMotion: Bool,
    isKeyboardVisible: Bool,
    isShowingTalkOverlay: Bool,
    hasTeleprompterProposal: Bool
  ) -> Bool {
    !isKeyboardVisible && !isShowingTalkOverlay && !hasTeleprompterProposal
  }
}

/// Chat-first pane policy: sidebar / main / right rail. No bottom bar.
enum AppShellOpenPane: Equatable {
  case none
  case sidebar
  case rail
}

enum AppShellPanePolicy {
  static func homeSurface(chatEnabled: Bool) -> AppShellTab {
    chatEnabled ? .chat : .profile
  }

  static func paneAfterLeadingSwipe(current _: AppShellOpenPane) -> AppShellOpenPane {
    .sidebar
  }

  static func paneAfterTrailingSwipe(current _: AppShellOpenPane) -> AppShellOpenPane {
    .rail
  }

  static func paneAfterDismiss() -> AppShellOpenPane {
    .none
  }

  /// The same ordered root ontology as canonicalSidebarNavigation on web.
  /// Inbox and Calendar are workflows within Work, not extra product roots.
  static func rootDestinations(chatEnabled: Bool, audienceEnabled: Bool) -> [AppShellTab] {
    var roots: [AppShellTab] = chatEnabled ? [.chat] : []
    roots.append(contentsOf: [.profile, .library])
    if audienceEnabled { roots.append(.audience) }
    return roots
  }

  static func childDestinations(of root: AppShellTab) -> [AppShellTab] {
    root == .library ? [.inbox, .calendar] : []
  }

  static func sidebarDestinations(chatEnabled: Bool, audienceEnabled: Bool) -> [AppShellTab] {
    rootDestinations(chatEnabled: chatEnabled, audienceEnabled: audienceEnabled)
      .flatMap { [$0] + childDestinations(of: $0) }
  }
}
