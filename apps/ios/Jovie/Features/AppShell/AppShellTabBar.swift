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

/// Gesture ownership (JOV-5201): chat-home pans open sidebar / right rail.
/// Other surfaces keep thumb-sized edge drags so Inbox triage still owns the
/// card. Horizontal pans never switch tabs.
enum AppShellGesturePolicy {
  static let leftEdgeOpenWidth: CGFloat = 44
  static let rightEdgeOpenWidth: CGFloat = 44
  static let openDistance: CGFloat = 72
  static let openPredicted: CGFloat = 120
  static let horizontalDominanceRatio: CGFloat = 1.35
  static let horizontalFollowDominanceRatio: CGFloat = horizontalDominanceRatio

  static func isDominantHorizontalSwipe(translationX: CGFloat, translationY: CGFloat) -> Bool {
    abs(translationX) > abs(translationY) * horizontalDominanceRatio
  }

  static func isHorizontalDragIntent(translationX: CGFloat, translationY: CGFloat) -> Bool {
    abs(translationX) >= 8 && abs(translationX) > abs(translationY) * horizontalFollowDominanceRatio
  }

  static func isInwardLibraryPan(startX: CGFloat, width: CGFloat, delta: CGPoint) -> Bool {
    guard isDominantHorizontalSwipe(translationX: delta.x, translationY: delta.y) else { return false }
    return (startX < leftEdgeOpenWidth && delta.x > 0)
      || (startX > width - rightEdgeOpenWidth && delta.x < 0)
  }

  /// Chat is the home pager: a full-width horizontal pan opens rails.
  static func allowsFullWidthRailSwipe(selectedTab: AppShellTab) -> Bool {
    selectedTab == .chat
  }

  /// Reduce Motion commits an accepted rail change without showing a partial
  /// pane during the drag.
  static func showsInteractiveRailProgress(reduceMotion: Bool) -> Bool {
    !reduceMotion
  }

  static func effectiveReduceMotion(environmentValue: Bool, arguments: [String]) -> Bool {
    environmentValue || arguments.contains("-ui-testing-reduce-motion")
  }

  static func isLeftEdgeOpen(startX: CGFloat, translationX: CGFloat, predictedX: CGFloat)
    -> Bool
  {
    startX < leftEdgeOpenWidth
      && (translationX > openDistance || predictedX > openPredicted)
  }

  static func isRightEdgeOpen(
    startX: CGFloat,
    containerWidth: CGFloat,
    translationX: CGFloat,
    predictedX: CGFloat
  ) -> Bool {
    startX > containerWidth - rightEdgeOpenWidth
      && (translationX < -openDistance || predictedX < -openPredicted)
  }

  static func isLeadingSwipeOpen(
    selectedTab: AppShellTab,
    startX: CGFloat,
    translationX: CGFloat,
    predictedX: CGFloat,
    translationY: CGFloat
  ) -> Bool {
    guard translationX > 0 else { return false }
    guard isDominantHorizontalSwipe(translationX: translationX, translationY: translationY) else {
      return false
    }
    if allowsFullWidthRailSwipe(selectedTab: selectedTab) {
      return translationX > openDistance || predictedX > openPredicted
    }
    return isLeftEdgeOpen(startX: startX, translationX: translationX, predictedX: predictedX)
  }

  static func isTrailingSwipeOpen(
    selectedTab: AppShellTab,
    startX: CGFloat,
    containerWidth: CGFloat,
    translationX: CGFloat,
    predictedX: CGFloat,
    translationY: CGFloat
  ) -> Bool {
    guard translationX < 0 else { return false }
    guard isDominantHorizontalSwipe(translationX: translationX, translationY: translationY) else {
      return false
    }
    if allowsFullWidthRailSwipe(selectedTab: selectedTab) {
      return translationX < -openDistance || predictedX < -openPredicted
    }
    return isRightEdgeOpen(
      startX: startX,
      containerWidth: containerWidth,
      translationX: translationX,
      predictedX: predictedX
    )
  }

  static func shouldFollowLeadingDrag(
    selectedTab: AppShellTab,
    startX: CGFloat,
    translationX: CGFloat,
    translationY: CGFloat
  ) -> Bool {
    guard translationX > 0,
          isHorizontalDragIntent(translationX: translationX, translationY: translationY)
    else { return false }
    if allowsFullWidthRailSwipe(selectedTab: selectedTab) {
      return true
    }
    return startX < leftEdgeOpenWidth
  }

  static func shouldFollowTrailingDrag(
    selectedTab: AppShellTab,
    startX: CGFloat,
    containerWidth: CGFloat,
    translationX: CGFloat,
    translationY: CGFloat
  ) -> Bool {
    guard translationX < 0,
          isHorizontalDragIntent(translationX: translationX, translationY: translationY)
    else { return false }
    if allowsFullWidthRailSwipe(selectedTab: selectedTab) {
      return true
    }
    return startX > containerWidth - rightEdgeOpenWidth
  }

  static func isRightEdgeClose(
    isRailOpen: Bool,
    translationX: CGFloat,
    predictedX: CGFloat
  ) -> Bool {
    isRailOpen
      && (translationX > openDistance || predictedX > openPredicted)
  }

  /// Tabs switch only via explicit selection — never via horizontal swipe.
  static func shouldSwitchTabFromHorizontalSwipe() -> Bool {
    false
  }

  /// Chat merch rails and Work's photo swipe deck own their horizontal
  /// swipes; elsewhere the shell's edge drag always wins.
  static func appliesSubviewExclusion(
    selectedTab: AppShellTab,
    isShowingDrawer: Bool,
    isShowingRightRail: Bool
  ) -> Bool {
    (selectedTab == .chat || selectedTab == .library) && !isShowingDrawer && !isShowingRightRail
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

// GH-12949: the recessed drawer base plane must be fully invisible while closed.
func appShellDrawerIsPresented(
  isShowingDrawer: Bool,
  drawerDragOffset: CGFloat
) -> Bool {
  isShowingDrawer || drawerDragOffset != 0
}

func appShellDrawerBasePlaneOpacity(
  isShowingDrawer: Bool,
  drawerDragOffset: CGFloat
) -> Double {
  appShellDrawerIsPresented(
    isShowingDrawer: isShowingDrawer,
    drawerDragOffset: drawerDragOffset
  ) ? 1 : 0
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

func appShellRightRailOpacity(isShowing: Bool, dragOffset: CGFloat) -> Double {
  (isShowing || dragOffset != 0) ? 1 : 0
}

func appShellHomeSurface(chatEnabled: Bool) -> AppShellTab {
  AppShellPanePolicy.homeSurface(chatEnabled: chatEnabled)
}

/// Keep the original touch point even if a scroll view delays pan recognition.
struct AppShellRailDrag {
  let startLocation: CGPoint
  let translation: CGSize
  let predictedX: CGFloat

  init(_ value: DragGesture.Value) {
    startLocation = value.startLocation
    translation = value.translation
    predictedX = value.predictedEndTranslation.width
  }

  init(start: CGPoint, delta: CGPoint, velocityX: CGFloat) {
    startLocation = start
    translation = CGSize(width: delta.x, height: delta.y)
    // Project the remaining travel using UIKit's normal per-millisecond decay.
    let rate = UIScrollView.DecelerationRate.normal.rawValue
    predictedX = delta.x + velocityX / 1000 * rate / (1 - rate)
  }
}

/// Library rows are full-width buttons inside a vertical scroll view. Recognize
/// inward pans alongside the scroll view instead of relying on a parent
/// SwiftUI DragGesture receiving the rest of a row's touch sequence.
struct LibraryEdgePan: UIGestureRecognizerRepresentable {
  let enabled: Bool
  let width: CGFloat
  let onChange: (AppShellRailDrag) -> Void
  let onEnd: (AppShellRailDrag) -> Void
  let onCancel: () -> Void

  func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator {
    Coordinator(converter: converter, width: width)
  }

  func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
    let pan = UIPanGestureRecognizer()
    pan.maximumNumberOfTouches = 1
    pan.delegate = context.coordinator
    pan.isEnabled = enabled
    return pan
  }

  func updateUIGestureRecognizer(_ pan: UIPanGestureRecognizer, context: Context) {
    context.coordinator.width = width
    if pan.isEnabled != enabled { pan.isEnabled = enabled }
  }

  func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
    switch pan.state {
    case .began, .changed, .ended:
      let drag = AppShellRailDrag(
        start: context.coordinator.start,
        delta: pan.translation(in: nil),
        velocityX: pan.velocity(in: nil).x
      )
      if pan.state == .ended { onEnd(drag) } else { onChange(drag) }
    case .cancelled, .failed:
      onCancel()
    default:
      break
    }
  }

  @MainActor
  final class Coordinator: NSObject, UIGestureRecognizerDelegate {
    let converter: CoordinateSpaceConverter
    var width: CGFloat
    private(set) var start = CGPoint.zero

    init(converter: CoordinateSpaceConverter, width: CGFloat) {
      self.converter = converter
      self.width = width
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
      guard gesture.numberOfTouches == 0 else { return false }
      start = converter.convert(globalPoint: touch.location(in: touch.window), to: .local)
      return start.x < AppShellGesturePolicy.leftEdgeOpenWidth
        || start.x > width - AppShellGesturePolicy.rightEdgeOpenWidth
    }

    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
      guard let pan = gesture as? UIPanGestureRecognizer else { return false }
      let delta = pan.translation(in: nil)
      return AppShellGesturePolicy.isInwardLibraryPan(startX: start.x, width: width, delta: delta)
    }

    func gestureRecognizer(
      _ gesture: UIGestureRecognizer,
      shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
    ) -> Bool {
      // SwiftUI buttons and scroll views can install private recognizer types.
      // This pan only begins for an inward horizontal drag at the shell edge.
      true
    }
  }
}
