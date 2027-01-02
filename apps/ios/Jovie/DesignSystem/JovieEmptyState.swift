import SwiftUI

struct JovieEmptyState: View {
  enum Artwork {
    case date(dimmed: Bool)
    case microphone, lock, phones, code(String)
    case rings, search
    case zero(dimmed: Bool)
    case beams(dimmed: Bool)
    case lens
    /// Words over whatever is already behind them.
    case bare
  }

  struct Action {
    let label: String
    let id: String
    let perform: () -> Void

    @MainActor static var settings: Self {
      .init(label: "Open Settings", id: "open-settings") {
        if let url = URL(string: UIApplication.openSettingsURLString) {
          UIApplication.shared.open(url)
        }
      }
    }
  }

  let artwork: Artwork
  let title: String
  var detail: String? = nil
  var action: Action?
  var filled = true
  var footer: Action?
  var busy = false

  @Environment(\.dynamicTypeSize) private var typeSize
  @ScaledMetric(relativeTo: .title) private var titleSize: CGFloat = 30.0
  @ScaledMetric private var detailSize: CGFloat = 15.0
  @ScaledMetric private var linkSize: CGFloat = 14.0
  @State private var top: CGFloat = 0
  @State private var settled = false

  var body: some View {
    if case .search = artwork {
      Text(verbatim: title)
        .font(JovieFont.body(size: searchSize))
        .foregroundStyle(JovieColor.textPrimary)
        .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
        .truncationMode(.middle)
        .multilineTextAlignment(.center)
        .padding(.horizontal, JovieSpacing.large)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    } else {
      illustratedContent
    }
  }

  @ScaledMetric private var searchSize: CGFloat = 17

  @ViewBuilder
  private var illustratedContent: some View {
    let height = UIScreen.main.bounds.height
    let space = max(0, height * 0.597 - top)
    let scale = min(1, height / 874, space / 280)
    VStack(spacing: 0) {
      illustration
        .frame(width: 360, height: 280)
        .scaleEffect(scale, anchor: .bottom)
        .frame(width: 0, height: space, alignment: .bottom)
        .frame(maxWidth: .infinity)
        .background(alignment: .top) {
          if !isBare { glow(space: space, center: space - 160 * scale) }
        }
        .accessibilityHidden(!isCode)
        .allowsHitTesting(false)

      Text(title)
        .font(JovieFont.display(size: titleSize, weight: .medium))
        .tracking(-0.032 * titleSize)
        .foregroundStyle(JovieColor.textPrimary)
        .accessibilityAddTraits(.isHeader)
      if let detail {
        Text(detail)
          .font(JovieFont.body(size: detailSize))
          .foregroundStyle(JovieColor.textSecondary)
          .padding(.top, JovieSpacing.small)
      }

      if let action {
        Button(action: action.perform) {
          Text(action.label).padding(.horizontal, JovieSpacing.large)
        }
        .buttonStyle(JoviePillButtonStyle(filled: filled))
        .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: true)
        .padding(.top, 22 - JoviePillButtonStyle.hitInset)
        .accessibilityIdentifier(action.id)
        .opacity(busy ? 0 : 1)
        .overlay {
          if busy { ProgressView("Authenticating") }
        }
      }
      if let footer {
        Spacer(minLength: 8)
        Button(action: footer.perform) {
          Text(LocalizedStringKey(footer.label))
            .font(JovieFont.body(size: linkSize))
            .foregroundStyle(JovieColor.textTertiary)
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityIdentifier(footer.id)
      }
    }
    .multilineTextAlignment(.center)
    .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
    .minimumScaleFactor(typeSize.isAccessibilitySize ? 1 : 0.75)
    .background {
      GeometryReader { proxy in
        // Follow the container while it settles, then measure once per layout
        // size and never in response to scrolling.
        let frame = proxy.frame(in: .global)
        Color.clear.onChange(of: CGPoint(x: frame.width, y: frame.minY), initial: true) { old, new in
          // A page sliding up is first measured one whole screen too low.
          if !settled || old.x != new.x {
            top = new.y.truncatingRemainder(dividingBy: max(1, UIScreen.main.bounds.height))
          }
        }
      }
    }
    .task {
      do { try await Task.sleep(for: .milliseconds(500)) } catch { return }
      settled = true
    }
  }

  /// Fades in below the header, where the page is clipped, so no edge shows there.
  private func glow(space: CGFloat, center: CGFloat) -> some View {
    let height = space + 300
    return Color.clear
      .frame(height: height)
      .overlay(alignment: .top) {
        RadialGradient(
          stops: [.init(color: lamp.opacity(0.056), location: 0),
                  .init(color: lamp.opacity(0.048), location: 0.2),
                  .init(color: lamp.opacity(0.036), location: 0.35),
                  .init(color: lamp.opacity(0.023), location: 0.5),
                  .init(color: lamp.opacity(0.009), location: 0.7),
                  .init(color: lamp.opacity(0), location: 1)],
          center: .center, startRadius: 0, endRadius: 300)
          .frame(width: 600, height: 600)
          .opacity(isDimmed ? 0.5 : 1)
          .offset(y: center - 300)
      }
      .mask {
        LinearGradient(
          stops: [.init(color: .clear, location: 0), .init(color: .black, location: 90 / height),
                  .init(color: .black, location: 1)],
          startPoint: .top, endPoint: .bottom
        )
        // The light runs past the page's own margins, so no edge shows at the sides.
        .padding(.horizontal, -120)
      }
  }

  @ViewBuilder
  private var illustration: some View {
    switch artwork {
    case let .date(dimmed):
      TimelineView(.everyMinute) { context in
        numeral(String(Calendar.current.component(.day, from: context.date)))
          .opacity(dimmed ? 0.33 : 1)
      }
    case .microphone:
      HStack(spacing: 16) {
        ForEach(0..<9, id: \.self) { index in
          Capsule().frame(width: 15, height: CGFloat(216 - abs(4 - index) * 42))
        }
      }
      .topLit()
      .offset(y: 4)
    case .lock:
      ZStack(alignment: .top) {
        ZStack(alignment: .top) {
          RoundedRectangle(cornerRadius: 64, style: .circular)
            .strokeBorder(lineWidth: 23)
            .frame(width: 128, height: 220)
            .frame(height: 116, alignment: .top)
            .clipped()
          RoundedRectangle(cornerRadius: 26, style: .circular)
            .frame(width: 196, height: 126)
            .offset(y: 112)
        }
        .frame(height: 238, alignment: .top)
        .topLit()
        // Light leaking from the keyhole: a wide wash, a close glow, then the slit.
        ZStack {
          Capsule().fill(lamp.opacity(0.22)).frame(width: 44, height: 76).blur(radius: 24)
          Capsule().fill(lamp.opacity(0.3)).frame(width: 13, height: 50).blur(radius: 8)
          Capsule().fill(lamp.opacity(0.86)).frame(width: 2, height: 44)
        }
        .frame(height: 44)
        .offset(y: 144)
      }
      .frame(height: 280, alignment: .top)
      .offset(y: 28)
    case .phones:
      HStack(spacing: JovieSpacing.large) {
        phone(tapped: false)
        phone(tapped: true)
      }
      .offset(y: -6)
    case let .code(code):
      Text(verbatim: code.count == 6 ? "\(code.prefix(3)) \(code.suffix(3))" : code)
        .font(JovieFont.display(size: 90, weight: .medium))
        .tracking(-4)
        .foregroundStyle(LinearGradient(colors: [lamp.opacity(0.9), lamp.opacity(0.5)],
                                         startPoint: .top, endPoint: .bottom))
        .accessibilityLabel(code.map { String($0) }.joined(separator: " "))
        .offset(y: 42)
    case .search, .bare:
      EmptyView()
    case .lens:
      ZStack {
        Circle().strokeBorder(lineWidth: 22).frame(width: 218, height: 218)
        Circle().strokeBorder(lineWidth: 10).frame(width: 126, height: 126).opacity(0.8)
      }
      .topLit()
      .overlay {
        // One reflection on the glass.
        Circle().trim(from: 0.62, to: 0.75)
          .stroke(lamp.opacity(0.7), style: StrokeStyle(lineWidth: 3, lineCap: .round))
          .frame(width: 68, height: 68)
      }
      .offset(y: -6)
    case .rings:
      ZStack {
        ForEach(0..<5, id: \.self) { index in
          let diameter = CGFloat(244 - index * 34)
          Circle()
            .strokeBorder(
              RadialGradient(
                colors: [lamp.opacity(0), lamp.opacity(0.2)],
                center: .center, startRadius: diameter / 2 - 17, endRadius: diameter / 2
              ),
              lineWidth: 17
            )
            .overlay { Circle().strokeBorder(lamp.opacity(0.36), lineWidth: 1) }
            .frame(width: diameter, height: diameter)
            .mask(LinearGradient(
              stops: [.init(color: .black, location: 0), .init(color: .black.opacity(0.1), location: 0.5),
                      .init(color: .clear, location: 0.85)],
              startPoint: .top, endPoint: .bottom
            ))
        }
      }
    case let .zero(dimmed):
      numeral("0").opacity(dimmed ? 0.33 : 1)
    case let .beams(dimmed):
      ZStack {
        ForEach([-1, 1] as [CGFloat], id: \.self) { direction in
          Beam()
            .fill(lamp.opacity(dimmed ? 0.07 : 0.155))
            .scaleEffect(x: direction)
            .blur(radius: 9)
        }
      }
      // The mask takes this size, so it has to hold both beams.
      .frame(width: 360, height: 360)
      .mask(LinearGradient(
        stops: [.init(color: .clear, location: 0),
                .init(color: .black.opacity(0.67), location: 0.28),
                .init(color: .black, location: 0.5),
                .init(color: .black.opacity(0.15), location: 0.85),
                .init(color: .clear, location: 1)],
        startPoint: .top, endPoint: .bottom
      ))
      .offset(y: -65)
    }
  }

  private var lamp: Color { JovieColor.emptyScreenLamp }

  private var isDimmed: Bool {
    switch artwork {
    case .date(dimmed: true), .zero(dimmed: true), .beams(dimmed: true): true
    default: false
    }
  }

  private var isBare: Bool {
    if case .bare = artwork { return true }
    return false
  }

  private var isCode: Bool {
    if case .code = artwork { return true }
    return false
  }

  private func phone(tapped: Bool) -> some View {
    RoundedRectangle(cornerRadius: 25)
      .stroke(LinearGradient(colors: [lamp.opacity(0.34), .clear],
                             startPoint: .top, endPoint: .bottom), lineWidth: 1)
      .frame(width: 135, height: 240)
      .overlay(alignment: .top) {
        Capsule().fill(JovieColor.backgroundBase).frame(width: 34, height: 10).padding(.top, JovieSpacing.medium)
      }
      .overlay {
        Text(verbatim: "842 193")
          .font(JovieFont.body(size: tapped ? 17 : 28, weight: .medium))
          .foregroundStyle(tapped ? JovieColor.textInverse : JovieColor.textPrimary.opacity(0.8))
          .frame(width: 108, height: 34)
          .background(lamp.opacity(tapped ? 0.65 : 0), in: Capsule())
          .overlay(alignment: .bottomTrailing) {
            if tapped {
              Circle().stroke(JovieColor.textPrimary.opacity(0.3), lineWidth: 1)
                .frame(width: 34, height: 34)
                .offset(y: 12)
            }
          }
      }
  }

  private func numeral(_ value: String) -> some View {
    Text(verbatim: value)
      .font(JovieFont.display(size: 290, weight: .regular))
      .fixedSize()
      // The digits' ink, not the taller line of text they sit in.
      .topLit(from: 0.2, to: 0.835)
      .offset(y: 11)
  }
}

/// Light from one side, widening as it falls across to the other.
private struct Beam: Shape {
  func path(in rect: CGRect) -> Path {
    Path { path in
      path.addLines([
        CGPoint(x: rect.midX - 104, y: rect.minY), CGPoint(x: rect.midX - 44, y: rect.minY),
        CGPoint(x: rect.midX + 128, y: rect.maxY), CGPoint(x: rect.midX + 8, y: rect.maxY),
      ])
      path.closeSubpath()
    }
  }
}

private extension View {
  /// One lamp from above, a little to the left. The whole shape shares one
  /// fall-off, so parts that overlap still read as a single piece.
  func topLit(from top: CGFloat = 0, to bottom: CGFloat = 1) -> some View {
    let lamp = JovieColor.emptyScreenLamp
    let start = UnitPoint(x: 0.5, y: top)
    return hidden()
      .overlay {
        LinearGradient(
          stops: [.init(color: lamp.opacity(0.2), location: 0.1),
                  .init(color: lamp.opacity(0.18), location: 0.325),
                  .init(color: lamp.opacity(0.1), location: 0.55),
                  .init(color: lamp.opacity(0.02), location: 0.775),
                  .init(color: lamp.opacity(0), location: 1)],
          startPoint: start, endPoint: UnitPoint(x: 0.5, y: bottom)
        )
      }
      .overlay {
        // One bright hairline where the light lands.
        lamp.overlay { self.offset(y: 1).blendMode(.destinationOut) }
          .compositingGroup()
          .mask(LinearGradient(
            stops: [.init(color: .black.opacity(0.36), location: 0),
                    .init(color: .black.opacity(0.26), location: 0.5),
                    .init(color: .clear, location: 0.85)],
            startPoint: start, endPoint: UnitPoint(x: 0.5, y: bottom)
          ))
      }
      .mask { self }
      .mask(LinearGradient(
        stops: [.init(color: .black.opacity(0.8), location: 0), .init(color: .black, location: 0.36),
                .init(color: .black.opacity(0.8), location: 0.7), .init(color: .black.opacity(0.68), location: 1)],
        startPoint: .leading, endPoint: .trailing
      ))
  }
}
