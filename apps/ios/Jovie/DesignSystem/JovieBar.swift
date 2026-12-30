import SwiftUI

/// Something the person should know, in the bar's place: two short lines and at
/// most two answers. `closes` puts an X in front of the words, and `opens` lets
/// a tap on the words bring back what the notice stands over.
struct JovieBarNotice: Equatable {
  let title: String
  let fact: String
  var quiet: String? = nil
  var pill: String? = nil
  var closes = false
  var opens = false
}

enum JovieBarState: Equatable {
  static let prompt = "Ask Jovie"
  case ask, small
  case approval(String, String, Bool, Bool)
  case undo(String, Bool, Date)
  case listening(Double)
  case question(String, String, String, String, String)
  case notice(JovieBarNotice)

  static func offline(_ fact: String) -> Self {
    .notice(.init(title: "You’re offline", fact: fact))
  }

  func isUndo(at time: Date) -> Bool {
    if case .undo(_, _, let deadline) = self { return deadline > time }
    return false
  }

  var name: String {
    switch self {
    case .ask: "ask"
    case .small: "small"
    case .approval: "approval"
    case .undo: "undo"
    case .listening: "listening"
    case .question: "question"
    case .notice: "notice"
    }
  }
}

/// The caller owns the composer and any decision. This view never schedules a send.
struct JovieBar<Ask: View>: View {
  let state: JovieBarState
  var primary: () -> Void = {}
  var secondary: () -> Void = {}
  /// The first button of an approval, or a notice's X or its words.
  var askAbout: () -> Void = {}
  var restore: () -> Void = {}
  @ViewBuilder var ask: () -> Ask

  @Environment(\.accessibilityReduceMotion) private var calm
  @Environment(\.dynamicTypeSize) private var size
  @AccessibilityFocusState private var undoFocused: Bool
  @State private var previous: JovieBarState?
  @State private var start = Date.distantPast
  @State private var visible = true
  @State private var expanded = true
  @State private var iconVisible = true
  @State private var shown: JovieBarState?

  private var current: JovieBarState {
    if let shown, shown.name != state.name { return shown }
    return state
  }

  var body: some View {
    content(current)
      .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
      .opacity(visible ? 1 : 0)
      .offset(x: calm || visible || current.name != "approval" ? 0 :
        (previous?.isUndo(at: start) == true ? -14 : 14))
      .background {
        Rectangle().fill(.ultraThinMaterial)
          .overlay(JovieColor.dock.opacity(0.88))
          .overlay(alignment: .top) {
            LinearGradient(colors: [.clear, JovieColor.borderStrong, .clear],
                           startPoint: .leading, endPoint: .trailing).frame(height: 0.5)
          }
          .ignoresSafeArea(.container, edges: .bottom)
          .opacity(current == .small || (calm && !visible) ? 0 : 1)
          .offset(y: !calm && current == .small ? 24 : 0)
          .animation(calm ? nil : JovieMotion.cinematic.speed(0.42 / 0.25), value: current == .small)
      }
      .overlay {
        // A notice starts where the mark would turn, so it only fades.
        if !calm, let previous, previous.name != "notice", state.name != "notice" {
          BarTransition(from: previous, to: state, start: start)
            .allowsHitTesting(false).accessibilityHidden(true)
        }
      }
      .task(id: state.name) {
        guard let old = shown, old.name != state.name else { shown = state; return }
        previous = old
        start = .now
        if !calm {
          withAnimation(JovieMotion.subtle.speed(0.15 / 0.13)) { iconVisible = false }
          if state.name == "undo" {
            withAnimation(JovieMotion.cinematic.speed(0.42 / 0.20)) { expanded = false }
          }
        }
        withAnimation(.linear(duration: calm ? 0.10 : 0.13)) { visible = false }
        do {
          try await Task.sleep(for: .milliseconds(calm ? 100 : 130))
          // A sleep that already finished doesn't throw when a newer state
          // cancels it, so check before writing over that newer state.
          try Task.checkCancellation()
          expanded = calm || state.name != "approval"
          shown = state
          if !calm {
            let delay = state.name == "undo" ? 340 : old.name == "listening" ? 750 :
              state.name == "listening" ? 510 : old.isUndo(at: start) ? 170 : 0
            try await Task.sleep(for: .milliseconds(delay))
            try Task.checkCancellation()
          }
          if !calm {
            withAnimation(JovieMotion.cinematic.speed(0.42 / 0.30)) { expanded = true }
            let delay = state.name == "approval" && old.name == "ask" ? 0.29 : 0
            withAnimation(JovieMotion.cinematic.speed(0.42 / 0.20).delay(delay)) { iconVisible = true }
          }
          withAnimation(calm ? .linear(duration: 0.15) : JovieMotion.cinematic.speed(0.42 / 0.26)) {
            visible = true
          }
          if case .undo(let title, _, _) = state {
            AccessibilityNotification.Announcement(title).post()
            undoFocused = true
          }
          try await Task.sleep(for: .seconds(1))
          try Task.checkCancellation()
          previous = nil
        } catch {
          if previous == old {
            visible = true
            expanded = true
            iconVisible = true
            previous = nil
          }
        }
      }
  }

  @ViewBuilder private func content(_ mode: JovieBarState) -> some View {
    switch mode {
    case .ask: ask()
    case .small:
      Button(action: restore) {
        BarMark().frame(width: 24, height: 24).frame(width: 44, height: 44)
          .contentShape(Rectangle())
      }.padding(.leading, 6).accessibilityLabel(JovieBarState.prompt)
    case .approval(let title, let fact, let yes, let no):
      row(title, fact, quiet: no ? "Reject" : nil, pill: yes ? "Approve" : nil) {
        Button(action: askAbout) {
          Image(systemName: "bubble.left").frame(width: 44, height: 44).contentShape(Rectangle())
        }
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(title + ", " + fact)
      .accessibilityActions {
        if yes { Button("Approve", action: primary) }
        if no { Button("Reject", action: secondary) }
        Button(JovieBarState.prompt, action: askAbout)
      }
    case .question(let icon, let title, let fact, let quiet, let pill):
      row(title, fact, quiet: quiet, pill: pill) {
        Image(systemName: icon).frame(width: 44, height: 44)
      }
    case .notice(let notice):
      row(notice.title, notice.fact, quiet: notice.quiet, pill: notice.pill,
          marked: notice.closes, open: notice.opens ? askAbout : nil) {
        if notice.closes {
          Button(action: askAbout) {
            Image(systemName: "xmark").frame(width: 44, height: 44).contentShape(Rectangle())
          }.accessibilityLabel("Close")
        }
      }
    case .undo(let title, let yes, let deadline):
      TimelineView(.periodic(from: deadline.addingTimeInterval(-4), by: 1)) { clock in
        let seconds = max(0, Int(ceil(deadline.timeIntervalSince(clock.date))))
        let fact = yes ? "Sends in \(seconds) second" + (seconds == 1 ? "" : "s") : "Nothing goes out"
        row(title, seconds == 0 ? "Sending…" : fact, quiet: seconds == 0 ? nil : "Undo", pill: nil) {
          TimelineView(.animation(minimumInterval: calm ? 1 : nil, paused: calm && seconds == 0)) { tick in
            let left = max(0, min(4, deadline.timeIntervalSince(tick.date)))
            BarMark(length: seconds == 0 ? 0.8 : (calm ? Double(seconds) : left) / 4,
                    turn: seconds == 0 && !calm ? -tick.date.timeIntervalSince(deadline) / 0.52 : 0,
                    radius: seconds == 0 ? 8 : 11, width: seconds == 0 ? 6 : 2)
              .frame(width: 24, height: 24)
              .overlay {
                if seconds > 0 {
                  Image(systemName: yes ? "checkmark" : "xmark").font(.caption.bold())
                }
              }
          }.frame(width: 44, height: 44)
        }
      }
    case .listening(let level):
      HStack(spacing: 2) {
        Button(action: secondary) {
          Image(systemName: "xmark").dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .frame(width: 44, height: 44)
        }.accessibilityLabel("Cancel")
        Canvas { context, bounds in
          for i in -8...8 {
            let peak = Double(9 - abs(i)) * (i.isMultiple(of: 2) ? 1.4 : 1)
            let h = 3 + peak * (calm ? 1 : level)
            let x = bounds.width / 2 + CGFloat(i) * min(8, bounds.width / 18)
            let rect = CGRect(x: x - 1.5, y: bounds.height / 2 - h, width: 3, height: h * 2)
            context.fill(Path(roundedRect: rect, cornerRadius: 1.5),
                         with: .color(JovieColor.dockVoice.opacity(calm ? 0.45 + 0.55 * level : 1)))
          }
        }.frame(height: 44).accessibilityLabel("Listening")
        action("Send", filled: true)
      }.padding(.leading, 6).padding(.trailing, 20).buttonStyle(.plain)
    }
  }

  private func row<Mark: View>(_ title: String, _ detail: String, quiet: String?, pill: String?,
                               marked: Bool = true, open: (() -> Void)? = nil,
                               @ViewBuilder mark: () -> Mark) -> some View {
    let large = size.isAccessibilitySize
    let layout = large ? AnyLayout(VStackLayout(alignment: .trailing, spacing: 4)) :
      AnyLayout(HStackLayout(spacing: 6))
    return layout {
      HStack(spacing: 2) {
        // The mark keeps its 44 pt slot while the words grow.
        mark().dynamicTypeSize(...DynamicTypeSize.accessibility1)
          .scaleEffect(iconVisible ? 1 : 0.5).opacity(iconVisible ? 1 : 0)
        if let open {
          Button(action: open) { words(title, detail).contentShape(Rectangle()) }
        } else {
          words(title, detail)
        }
      }
      ViewThatFits(in: .horizontal) {
        HStack(spacing: 14) { actions(quiet, pill) }.fixedSize()
        VStack(alignment: .trailing) { actions(quiet, pill) }
      }
    }
    .foregroundStyle(JovieColor.textPrimary).buttonStyle(.plain)
    .padding(.leading, marked ? 6 : 20).padding(.trailing, 20).padding(.vertical, large ? 8 : 0)
  }

  private func words(_ title: String, _ detail: String) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(title).font(JovieFont.body(size: 15, weight: .medium))
        .frame(minHeight: 20)
      if !detail.isEmpty {
        Text(detail).font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textSecondary).frame(minHeight: 17)
      }
    }.lineLimit(size.isAccessibilitySize ? nil : 1).fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
  }

  @ViewBuilder private func actions(_ quiet: String?, _ pill: String?) -> some View {
    if let quiet { action(quiet, filled: false).accessibilityFocused($undoFocused) }
    if let pill { action(pill, filled: true) }
  }

  private func action(_ label: String, filled: Bool) -> some View {
    Button(action: filled ? primary : secondary) {
      Text(label).font(JovieFont.body(size: 14, weight: .medium)).fixedSize()
        .foregroundStyle(filled ? JovieColor.textInverse : JovieColor.textPrimary)
        .opacity(expanded ? 1 : 0)
        .animation(calm ? nil : JovieMotion.subtle.delay(expanded ? (filled ? 0.09 : 0.15) : 0),
                   value: expanded)
        .padding(.horizontal, filled ? 16 : 0)
        .frame(minHeight: 34)
        .background {
          if filled {
            Capsule().fill(JovieColor.imageForeground)
              .mask(PillOpening(progress: expanded ? 1 : 0))
          }
        }
        .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
    }
  }
}

/// The resting bar on a screen that isn't Chat. The words open Chat about that
/// screen, and the microphone starts talking from where the person is.
struct JovieAskBar: View {
  @Environment(\.openTalk) private var openTalk
  let label: String
  let id: String
  var notice: JovieBarState? = nil
  let ask: () -> Void

  var body: some View {
    JovieBar(state: notice ?? .ask, ask: {
      HStack(spacing: 2) {
        Button(action: ask) {
          HStack(spacing: 2) {
            Image(systemName: "plus").font(.system(size: 17, weight: .semibold))
              .frame(width: 44, height: 44)
            Text(JovieBarState.prompt).font(JovieFont.body(size: 16))
              .foregroundStyle(JovieColor.textSecondary).lineLimit(1).minimumScaleFactor(0.7)
              .frame(maxWidth: .infinity, alignment: .leading)
          }.contentShape(Rectangle())
        }
        .accessibilityLabel(label)
        .accessibilityIdentifier(id)
        if let openTalk {
          Button(action: openTalk) {
            Image(systemName: "mic").font(.system(size: 15, weight: .semibold))
              .frame(width: 44, height: 44).contentShape(Rectangle())
          }
          .accessibilityLabel("Talk")
          .accessibilityHint("Opens voice capture")
        }
      }
      .foregroundStyle(JovieColor.textPrimary).buttonStyle(.plain).padding(6)
    })
  }
}

extension EnvironmentValues {
  @Entry var openTalk: (() -> Void)? = nil
}

/// Keeps a sliding page inside the sides and top. A bar docked at the bottom
/// still fills the space around the home indicator, down to the screen's edge.
struct ShellContentClip: Shape {
  var isElevated = false

  func path(in rect: CGRect) -> Path {
    if isElevated {
      return RoundedRectangle(cornerRadius: JovieRadius.xLarge, style: .continuous).path(in: rect)
    }
    return Path(CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height + 100))
  }
}

private struct PillOpening: Shape {
  var progress: CGFloat
  var animatableData: CGFloat {
    get { progress }
    set { progress = newValue }
  }

  func path(in rect: CGRect) -> Path {
    let inset = max(0, rect.width - rect.height) * (1 - progress) / 2
    return Capsule().path(in: rect.insetBy(dx: inset, dy: 0))
  }
}

/// A single arc unbends into the microphone baseline. SwiftUI coordinates
/// increase downwards, so negative turns move the leading tip counterclockwise.
private struct BarMark: View {
  var length = 0.94
  var turn = 0.0
  var radius = 8.0
  var width = 6.0
  var bend = 0.0

  func path(at center: CGPoint) -> Path {
    var path = Path()
    let curvature = (1 - bend) / max(radius, 0.01)
    let span = 2 * Double.pi * radius * length
    let distance = span + (132 - span) * pow(bend, 4)
    for i in 0...60 {
      let s = (Double(i) / 60 - 0.5) * distance
      let x = curvature < 0.0001 ? s : sin(curvature * s) / curvature
      let y = curvature < 0.0001 ? 0 : radius - (1 - cos(curvature * s)) / curvature
      let angle = 2 * Double.pi * turn
      let point = CGPoint(x: center.x + x * cos(angle) - y * sin(angle),
                          y: center.y + x * sin(angle) + y * cos(angle))
      if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
    }
    return path
  }

  var body: some View {
    Canvas { context, size in
      context.stroke(path(at: CGPoint(x: size.width / 2, y: size.height / 2)),
                     with: .color(JovieColor.textPrimary),
                     style: StrokeStyle(lineWidth: width, lineCap: .round))
    }
  }
}

/// Transient artwork runs only during a transition. All interpolation is
/// drawing work, with no per-frame geometry preferences or row measurement.
private struct BarTransition: View {
  let from: JovieBarState
  let to: JovieBarState
  let start: Date

  var body: some View {
    TimelineView(.animation) { time in
      Canvas { context, size in
        let ms = time.date.timeIntervalSince(start) * 1000
        func phase(_ delay: Double, _ duration: Double) -> Double {
          min(1, max(0, (ms - delay) / duration))
        }
        func ease(_ delay: Double, _ duration: Double) -> Double {
          1 - pow(1 - phase(delay, duration), 3)
        }
        let white = JovieColor.textPrimary
        let mid = size.height / 2
        var center = CGPoint(x: 28, y: mid)
        var mark = BarMark()
        var tint = white
        if case .undo(_, let yes, _) = to {
          let close = yes ? 200.0 : 160.0
          let roll = ease(close, yes ? 280 : 300)
          let w = 34 + (yes ? 54 : 0) * (1 - ease(0, close)) - 10 * roll
          let x = 28 + (size.width - (yes ? 92 : 174)) * (1 - roll)
          let rect = CGRect(x: x - w / 2, y: mid - 17 + 5 * roll, width: w, height: 34 - 10 * roll)
          context.opacity = 1 - phase(460, 180)
          context.fill(Path(roundedRect: rect, cornerRadius: 17),
                       with: .color(yes ? white : JovieColor.dockReject))
          return
        } else if from.name == "undo" && !from.isUndo(at: start) {
          let close = ease(0, 130)
          mark.radius = 8 * (1 - close)
          mark.length = 1
          context.opacity = 1 - phase(100, 30)
        } else if case .undo(_, _, let deadline) = from {
          let fill = ease(0, 300)
          mark.turn = fill
          let left = min(1, max(0, deadline.timeIntervalSince(start) / 4))
          mark.length = (left + (1 - left) * fill) * (1 - phase(300, 210))
          mark.width = 2 + 4 * fill
        } else if to.name == "listening" || from.name == "listening" {
          let opening = to.name == "listening"
          let move = opening ? ease(0, 340) : 1 - ease(140, 340)
          center.x += (size.width / 2 - 28) * move
          mark.bend = opening ? ease(340, 300) : 1 - ease(140, 280)
          mark.width = 6 - 3 * mark.bend
          mark.turn = opening ? -move : -phase(420, 460)
          tint = move > 0.5 ? JovieColor.dockVoice : white
          context.opacity = opening ? 1 - phase(640, 260) : 1 - phase(880, 130)
        } else {
          let rise = from == .small ? 1 : ease(50, 240)
          let fall = to == .small ? 0 : phase(from == .small ? 0 : 290, 210)
          mark.length = 0.94 * rise * (1 - fall)
          mark.turn = -rise - fall * 0.55
          mark.radius = 4 + 4 * rise - 5 * fall
          if to == .small { context.opacity = 1 - phase(250, 100) }
        }
        if mark.length > 0 {
          context.stroke(mark.path(at: center), with: .color(tint),
                         style: StrokeStyle(lineWidth: mark.width, lineCap: .round))
        }
      }
    }
  }
}
