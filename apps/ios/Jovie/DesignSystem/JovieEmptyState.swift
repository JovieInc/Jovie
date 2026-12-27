import SwiftUI

struct JovieEmptyState: View {
  enum Artwork {
    case date(dimmed: Bool)
    case microphone, lock, phones, code(String)
    case rings, search
    case zero
    case beams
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
    VStack(spacing: 0) {
      illustration
        .frame(width: 360, height: 280)
        .background {
          // Larger than the drawing, so the glow fades out before its own edge.
          RadialGradient(colors: [.white.opacity(0.03), .clear],
                         center: .center, startRadius: 0, endRadius: 200)
            .frame(width: 400, height: 400)
        }
        .scaleEffect(min(1, height / 874, space / 280), anchor: .bottom)
        .frame(width: 0, height: space, alignment: .bottom)
        .frame(maxWidth: .infinity)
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
          if !settled || old.x != new.x { top = new.y }
        }
      }
    }
    .task {
      do { try await Task.sleep(for: .milliseconds(500)) } catch { return }
      settled = true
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
          Capsule()
            .frame(width: 15, height: CGFloat(216 - abs(4 - index) * 42))
            .topLit()
        }
      }
    case .lock:
      ZStack(alignment: .bottom) {
        ZStack(alignment: .top) {
          RoundedRectangle(cornerRadius: 54)
            .stroke(lineWidth: 22)
            .frame(width: 106, height: 174)
          RoundedRectangle(cornerRadius: 26)
            .frame(width: 196, height: 122)
            .offset(y: 100)
        }
        .frame(height: 222, alignment: .top)
        .topLit()
        Capsule()
          .fill(JovieColor.textPrimary.opacity(0.8))
          .frame(width: 2, height: 44)
          .shadow(color: .white, radius: 6)
          .shadow(color: .white, radius: 16)
          .padding(.bottom, 48)
      }
    case .phones:
      HStack(spacing: JovieSpacing.large) {
        phone(tapped: false)
        phone(tapped: true)
      }
    case let .code(code):
      Text(verbatim: code.count == 6 ? "\(code.prefix(3)) \(code.suffix(3))" : code)
        .font(JovieFont.display(size: 90, weight: .medium))
        .tracking(-4)
        .foregroundStyle(LinearGradient(colors: [.white, .white.opacity(0.55)],
                                         startPoint: .top, endPoint: .bottom))
        .accessibilityLabel(code.map { String($0) }.joined(separator: " "))
        .offset(y: 42)
    case .search:
      EmptyView()
    case .rings:
      ZStack {
        ForEach(0..<5, id: \.self) { index in
          let diameter = CGFloat(244 - index * 34)
          Circle()
            .strokeBorder(
              RadialGradient(
                colors: [.clear, .white.opacity(0.19)],
                center: .center, startRadius: diameter / 2 - 17, endRadius: diameter / 2
              ),
              lineWidth: 17
            )
            .overlay { Circle().strokeBorder(JovieColor.textPrimary.opacity(0.3), lineWidth: 1) }
            .frame(width: diameter, height: diameter)
            .mask(LinearGradient(colors: [.white, .clear], startPoint: .top, endPoint: .center))
        }
      }
    case .zero:
      numeral("0")
    case .beams:
      ZStack {
        ForEach([-1, 1] as [CGFloat], id: \.self) { direction in
          Beam()
            .fill(JovieColor.textPrimary.opacity(0.17))
            .scaleEffect(x: direction)
            .blur(radius: 9)
        }
      }
      // The mask takes this size, so it has to hold both beams.
      .frame(width: 360, height: 360)
      .mask(LinearGradient(
        stops: [.init(color: .clear, location: 0),
                .init(color: .white.opacity(0.67), location: 0.28),
                .init(color: .white, location: 0.5),
                .init(color: .white.opacity(0.15), location: 0.85),
                .init(color: .clear, location: 1)],
        startPoint: .top, endPoint: .bottom
      ))
      .offset(y: -65)
    }
  }

  private var isCode: Bool {
    if case .code = artwork { return true }
    return false
  }

  private func phone(tapped: Bool) -> some View {
    RoundedRectangle(cornerRadius: 25)
      .stroke(LinearGradient(colors: [.white.opacity(0.3), .clear],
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
          .background(JovieColor.textPrimary.opacity(tapped ? 0.65 : 0), in: Capsule())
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
      .topLit()
      .offset(y: -13)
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
  func topLit() -> some View {
    foregroundStyle(LinearGradient(
      stops: [.init(color: .white.opacity(0.19), location: 0.18),
              .init(color: .white.opacity(0.13), location: 0.48),
              .init(color: .clear, location: 0.82)],
      startPoint: .top, endPoint: .bottom
    ))
    .overlay {
      self.foregroundStyle(JovieColor.textPrimary)
        .overlay { self.offset(y: 1).blendMode(.destinationOut) }
        .compositingGroup()
        .mask(LinearGradient(colors: [.white.opacity(0.3), .clear],
                             startPoint: .top, endPoint: .center))
    }
  }
}
