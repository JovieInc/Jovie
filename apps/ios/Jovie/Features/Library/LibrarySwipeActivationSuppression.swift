import SwiftUI
import UIKit

/// Full-width library rows are buttons, and a SwiftUI button fires its action
/// on touch-up inside its bounds however far the touch travelled. A horizontal
/// swipe that starts and ends inside a row therefore activated it: mid-surface
/// swipes opened assets under the gesture (JOV-18763) and, on the item screen,
/// the mis-fired action closed the drawer an edge swipe had just opened. Rows
/// observe the current touch with a simultaneous drag and gate their actions
/// on the movement it measured; a tap never moves that far, and VoiceOver
/// activation bypasses gestures entirely.
enum LibrarySwipeActivationPolicy {
  /// Touch movement at or beyond this distance suppresses row activation.
  static let minimumSwipeDistance: CGFloat = 10
}

struct LibrarySwipeActivationSuppression: UIGestureRecognizerRepresentable {
  @Binding var isSuppressed: Bool

  func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator {
    Coordinator(isSuppressed: $isSuppressed)
  }

  func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
    let pan = UIPanGestureRecognizer()
    pan.maximumNumberOfTouches = 1
    pan.cancelsTouchesInView = false
    pan.delegate = context.coordinator
    return pan
  }

  func updateUIGestureRecognizer(_ pan: UIPanGestureRecognizer, context: Context) {
    context.coordinator.isSuppressed = $isSuppressed
  }

  func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
    context.coordinator.handle(pan)
  }

  @MainActor
  final class Coordinator: NSObject, UIGestureRecognizerDelegate {
    var isSuppressed: Binding<Bool>?

    init(isSuppressed: Binding<Bool>) {
      self.isSuppressed = isSuppressed
    }

    func handle(_ pan: UIPanGestureRecognizer) {
      guard pan.state == .changed else { return }
      let translation = pan.translation(in: nil)
      let moved =
        abs(translation.x) > LibrarySwipeActivationPolicy.minimumSwipeDistance
        || abs(translation.y) > LibrarySwipeActivationPolicy.minimumSwipeDistance
      if isSuppressed?.wrappedValue != moved { isSuppressed?.wrappedValue = moved }
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
      isSuppressed?.wrappedValue = false
      return true
    }

    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool { true }

    func gestureRecognizer(
      _ gestureRecognizer: UIGestureRecognizer,
      shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool { true }

    func gestureRecognizer(
      _ gestureRecognizer: UIGestureRecognizer,
      shouldRequireFailureOf otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool { false }

    func gestureRecognizer(
      _ gestureRecognizer: UIGestureRecognizer,
      shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool { false }
  }
}

extension View {
  func librarySwipeActivationSuppression(_ isSuppressed: Binding<Bool>) -> some View {
    gesture(LibrarySwipeActivationSuppression(isSuppressed: isSuppressed))
  }
}
