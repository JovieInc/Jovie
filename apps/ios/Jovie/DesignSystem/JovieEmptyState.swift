import SwiftUI

struct JovieEmptyState: View {
  enum Artwork {
    case date(dimmed: Bool)
    case zero
    case beams
  }

  struct Action {
    let label: String
    let id: String
    let perform: () -> Void
  }

  let artwork: Artwork
  let title: String
  let detail: String
  var action: Action?
  var filled = true
  var footer: Action?

  @Environment(\.dynamicTypeSize) private var typeSize
  @ScaledMetric(relativeTo: .title) private var titleSize: CGFloat = 30.0
  @ScaledMetric private var detailSize: CGFloat = 15.0
  @ScaledMetric private var linkSize: CGFloat = 14.0
  @State private var top: CGFloat = 0

  var body: some View {
    let height = UIScreen.main.bounds.height
    let space = max(0, height * 0.597 - top)
    VStack(spacing: 0) {
      illustration
        .frame(width: 360, height: 280)
        .background(RadialGradient(colors: [.white.opacity(0.03), .clear],
                                   center: .center, startRadius: 0, endRadius: 200))
        .scaleEffect(min(1, height / 874, space / 280), anchor: .bottom)
        .frame(width: 0, height: space, alignment: .bottom)
        .frame(maxWidth: .infinity)
        .accessibilityHidden(true)
        .allowsHitTesting(false)

      Text(title)
        .font(JovieFont.display(size: titleSize, weight: .medium))
        .tracking(-0.032 * titleSize)
        .foregroundStyle(JovieColor.textPrimary)
        .accessibilityAddTraits(.isHeader)
      Text(detail)
        .font(JovieFont.body(size: detailSize))
        .foregroundStyle(JovieColor.textSecondary)
        .padding(.top, 8)

      if let action {
        Button(action: action.perform) {
          Text(action.label).padding(.horizontal, JovieSpacing.large)
        }
        .buttonStyle(JoviePillButtonStyle(filled: filled))
        .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: true)
        .padding(.top, 22 - JoviePillButtonStyle.hitInset)
        .accessibilityIdentifier(action.id)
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
        // Measure once per layout size, never in response to scrolling.
        Color.clear.onChange(of: proxy.size.width, initial: true) {
          top = proxy.frame(in: .global).minY
        }
      }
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
    case .zero:
      numeral("0")
    case .beams:
      ZStack {
        ForEach([-1.0, 1.0], id: \.self) { direction in
          Capsule()
            .fill(JovieColor.textPrimary.opacity(0.14))
            .frame(width: 90, height: 360)
            .rotationEffect(.degrees(direction * 26))
            .blur(radius: 14)
        }
      }
      .mask(LinearGradient(colors: [.clear, .white, .clear], startPoint: .top, endPoint: .bottom))
      .offset(y: -65)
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
