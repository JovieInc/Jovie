import SwiftUI
import UIKit

struct AppShellRailSwipeExclusionFramesKey: PreferenceKey {
  static var defaultValue: [CGRect] = []

  static func reduce(value: inout [CGRect], nextValue: () -> [CGRect]) {
    value.append(contentsOf: nextValue())
  }
}

@MainActor
final class AppShellRailSwipeExclusionStore {
  var frames: [CGRect] = []
}

extension View {
  func excludesAppShellRailSwipe() -> some View {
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

/// A directional UIKit pan can recognize alongside a vertical scroll view's
/// pan. Registered horizontal controls keep exclusive ownership of their drag.
struct AppShellRailPan: UIGestureRecognizerRepresentable {
  let canBegin: (CGPoint, CGSize) -> Bool
  let onChange: (CGSize) -> Void
  let onEnd: (CGSize, CGFloat) -> Void
  let onCancel: () -> Void

  func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator {
    Coordinator(converter: converter, canBegin: canBegin)
  }

  func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
    let pan = UIPanGestureRecognizer()
    pan.maximumNumberOfTouches = 1
    pan.delegate = context.coordinator
    return pan
  }

  func updateUIGestureRecognizer(_ recognizer: UIPanGestureRecognizer, context: Context) {
    context.coordinator.canBegin = canBegin
  }

  func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context: Context) {
    let translation = context.coordinator.translation(of: recognizer)
    switch recognizer.state {
    case .began, .changed:
      onChange(translation)
    case .ended:
      let velocity = context.converter.velocity(in: .named("app-shell"))?.x ?? 0
      onEnd(translation, velocity)
    case .cancelled, .failed:
      onCancel()
    default:
      break
    }
  }

  @MainActor
  final class Coordinator: NSObject, UIGestureRecognizerDelegate {
    let converter: CoordinateSpaceConverter
    var canBegin: (CGPoint, CGSize) -> Bool

    init(converter: CoordinateSpaceConverter, canBegin: @escaping (CGPoint, CGSize) -> Bool) {
      self.converter = converter
      self.canBegin = canBegin
    }

    func translation(of pan: UIPanGestureRecognizer) -> CGSize {
      let delta = converter.translation(in: .named("app-shell")) ?? pan.translation(in: pan.view)
      return CGSize(width: delta.x, height: delta.y)
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
      guard let pan = gestureRecognizer as? UIPanGestureRecognizer else { return false }
      let delta = translation(of: pan)
      let location = converter.location(in: .named("app-shell"))
      let start = CGPoint(x: location.x - delta.width, y: location.y - delta.height)
      return canBegin(start, delta)
    }

    func gestureRecognizer(
      _ gestureRecognizer: UIGestureRecognizer,
      shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
      otherGestureRecognizer is UIPanGestureRecognizer
        && !(otherGestureRecognizer is UIScreenEdgePanGestureRecognizer)
    }
  }
}

/// Horizontal drags navigate the three shell panes, independent of the selected surface.
enum AppShellGesturePolicy {
  static let openDistance: CGFloat = 72
  static let openPredicted: CGFloat = 120
  static let horizontalDominanceRatio: CGFloat = 1.35

  static func isDominantHorizontalSwipe(translationX: CGFloat, translationY: CGFloat) -> Bool {
    abs(translationX) > abs(translationY) * horizontalDominanceRatio
  }

  static func destination(
    from pane: AppShellOpenPane,
    hasPushedDestination: Bool,
    translation: CGSize
  ) -> AppShellOpenPane? {
    guard isDominantHorizontalSwipe(
      translationX: translation.width,
      translationY: translation.height
    ) else { return nil }

    let isLeading = translation.width > 0
    switch pane {
    case .none:
      if !isLeading { return .rail }
      return hasPushedDestination ? nil : .sidebar
    case .sidebar:
      return isLeading ? nil : AppShellOpenPane.none
    case .rail:
      return isLeading ? AppShellOpenPane.none : nil
    }
  }

  static func reachesPane(translationX: CGFloat, predictedX: CGFloat) -> Bool {
    let direction: CGFloat = translationX > 0 ? 1 : -1
    return abs(translationX) > openDistance || predictedX * direction > openPredicted
  }

  static func isExcluded(startLocation: CGPoint, frames: [CGRect], pane: AppShellOpenPane) -> Bool {
    pane == .none && frames.contains { $0.contains(startLocation) }
  }

  /// Reduce Motion commits an accepted rail change without showing a partial
  /// pane during the drag.
  static func showsInteractiveRailProgress(reduceMotion: Bool) -> Bool {
    !reduceMotion
  }

  static func effectiveReduceMotion(environmentValue: Bool, arguments: [String]) -> Bool {
    environmentValue || arguments.contains("-ui-testing-reduce-motion")
  }

  /// Tabs switch only via explicit selection — never via horizontal swipe.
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
