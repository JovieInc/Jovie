import SwiftUI

/// Stored by the parent so switching drawer destinations doesn't restart the reveal.
struct AudienceNumbers: Hashable {
  let views: Int
  let change: String?
  let days: [Int]?
  let values: [Int]

  init(_ response: MobileAudienceHighlightsResponse) {
    views = response.heroValue
    days = response.chartValues
    change = response.signedChange
    values = response.displayTiles.map(\.value)
  }
}

struct AudienceHighlightsView: View {
  @Environment(\.openAudienceProfile) private var openProfile
  let state: AudienceHighlightsLoadState
  @Binding var lastNumbers: AudienceNumbers?
  let isOffline: Bool
  let onRetry: () async -> Void
  let onAskJovie: (String) -> Void

  var body: some View {
    ScrollView {
      content
        .padding(.vertical, 16)
    }
    .background(JovieColor.backgroundBase.ignoresSafeArea())
    .accessibilityIdentifier("audience-highlights")
  }

  @ViewBuilder
  private var content: some View {
    switch state {
    case .idle, .loading:
      AudienceLoading()
    case let .error(message):
      VStack(spacing: JovieSpacing.large) {
        Text(message)
          .font(JovieFont.body(size: 16, weight: .medium))
          .foregroundStyle(JovieColor.textPrimary)
          .multilineTextAlignment(.center)
        Button("Retry") {
          Task { await onRetry() }
        }
        .buttonStyle(JoviePillButtonStyle(filled: true))
      }
      .padding(.horizontal, 20)
      .frame(maxWidth: .infinity, minHeight: 280)
    case let .loaded(response):
      if response.heroValue == 0 && response.statTiles.allSatisfy({ $0.value == 0 }) {
        JovieEmptyState(
          artwork: .beams, title: "Nobody yet",
          detail: "Share your card and fans show up here.",
          action: openProfile.map { .init(label: "Open your card", id: "audience-open-card", perform: $0) }
        )
        .padding(.horizontal, 20)
      } else {
        loadedContent(response: response)
      }
    }
  }

  private func loadedContent(response: MobileAudienceHighlightsResponse) -> some View {
    let numbers = AudienceNumbers(response)
    return VStack(spacing: 16) {
      AudienceReport(numbers: numbers, tiles: response.displayTiles, lastNumbers: $lastNumbers)
        .id(numbers)
      askAction(response)
        .padding(.horizontal, 20)
    }
  }

  private func askAction(_ response: MobileAudienceHighlightsResponse) -> some View {
    VStack(spacing: 12) {
      Button {
        onAskJovie(response.chatPrompt)
      } label: {
        HStack(spacing: JovieSpacing.medium) {
          Image(systemName: "sparkles")
            .font(.system(size: 16, weight: .semibold))

          Text("Ask Jovie about your audience")
            .font(JovieFont.body(size: 16, weight: .semibold))
            .multilineTextAlignment(.leading)

          Spacer(minLength: 0)
        }
        .foregroundStyle(JovieColor.textPrimary)
        .padding(.horizontal, JovieSpacing.large)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity)
        .background(JovieColor.surface1, in: RoundedRectangle(cornerRadius: JovieRadius.medium, style: .continuous))
        .overlay {
          RoundedRectangle(cornerRadius: JovieRadius.medium, style: .continuous)
            .stroke(JovieColor.borderDefault, lineWidth: 1)
        }
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("audience-highlights-ask-jovie")

      if isOffline {
        Text("Offline. Showing the last loaded audience highlights.")
          .font(JovieFont.body(size: 13, weight: .medium))
          .foregroundStyle(JovieColor.textTertiary)
      }
    }
  }
}

private struct AudienceReport: View {
  let numbers: AudienceNumbers
  let tiles: [MobileAudienceHighlightsStatTile]
  @Binding var lastNumbers: AudienceNumbers?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @ScaledMetric private var heroHeight: CGFloat = 94
  @ScaledMetric private var labelHeight: CGFloat = 20

  var body: some View {
    let complete = reduceMotion || lastNumbers == numbers
    VStack(alignment: .leading, spacing: 0) {
      VStack(alignment: .leading, spacing: 0) {
        Text("Profile views, last 7 days")
          .font(JovieFont.body(size: 15))
          .foregroundStyle(JovieColor.textSecondary)
          .frame(minHeight: labelHeight)
          .accessibilityIdentifier("audience-highlights-header")
        AudienceCount(value: numbers.views, complete: complete)
          .font(JovieFont.body(size: 76))
          .frame(minHeight: heroHeight)
          .accessibilityIdentifier("audience-highlights-hero-value")
        if let change = numbers.change {
          let tint = change.hasPrefix("-") ? JovieColor.audienceDecrease : JovieColor.audienceIncrease
          Text("\(Text(change).foregroundColor(tint)) on last week")
            .font(JovieFont.body(size: 16))
            .foregroundStyle(JovieColor.textSecondary)
            .frame(minHeight: labelHeight)
            .accessibilityIdentifier("audience-highlights-hero-delta")
        } else if numbers.days != nil {
          Color.clear.frame(height: labelHeight).accessibilityHidden(true)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 20)
      .accessibilityElement(children: .contain)
      .accessibilityIdentifier("audience-highlights-hero")

      if let days = numbers.days {
        AudienceChart(days: days, complete: complete)
          .frame(height: 200)
      }

      VStack(spacing: 0) {
        ForEach(Array(tiles.enumerated()), id: \.element.id) { index, tile in
          let fraction = numbers.views > 0 ? min(1, max(0, CGFloat(tile.value) / CGFloat(numbers.views))) : 0
          VStack(spacing: JovieSpacing.small) {
            HStack {
              Text(tile.label).foregroundStyle(JovieColor.textSecondary)
              Spacer(minLength: 8)
              AudienceCount(value: tile.value, complete: complete)
            }
            .font(JovieFont.body(size: 16))
            Capsule()
              .fill(JovieColor.imageForeground.opacity(0.09))
              .overlay {
                Capsule()
                  .fill(JovieColor.imageForeground.opacity(0.66))
                  .scaleEffect(x: complete ? fraction : 0, y: 1, anchor: .leading)
                  .animation(reduceMotion ? nil : .easeOut(duration: 0.55).delay(Double(index) * 0.07), value: complete)
              }
              .frame(height: 3)
              .accessibilityHidden(true)
          }
          .frame(minHeight: 58)
          .accessibilityElement(children: .contain)
          .accessibilityIdentifier("audience-highlights-stat-\(tile.label)")
        }
      }
      .padding(.horizontal, 20)
      .accessibilityElement(children: .contain)
      .accessibilityIdentifier("audience-highlights-stat-tiles")
    }
    .foregroundStyle(JovieColor.textPrimary)
    .task {
      guard lastNumbers != numbers else { return }
      await Task.yield()
      guard !Task.isCancelled else { return }
      lastNumbers = numbers
    }
  }
}

private struct AudienceCount: View {
  let value: Int
  let complete: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    Text(value.formatted())
      .foregroundColor(.clear)
      .overlay(alignment: .trailing) {
        CountingText(amount: complete ? Double(value) : 0)
          .foregroundStyle(JovieColor.textPrimary)
          .accessibilityHidden(true)
          .animation(reduceMotion ? nil : .easeOut(duration: 0.95), value: complete)
      }
      .lineLimit(1)
      .minimumScaleFactor(0.2)
      .monospacedDigit()
      .accessibilityLabel(value.formatted())
  }
}

private struct CountingText: View, Animatable {
  var amount: Double
  var animatableData: Double {
    get { amount }
    set { amount = newValue }
  }
  var body: some View {
    Text(Int(amount.rounded()).formatted())
  }
}

private struct AudienceChart: View {
  let days: [Int]
  let complete: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  private let blue = JovieColor.audienceLine

  static func curve(_ days: [Int], in size: CGSize) -> Path {
    let peak = CGFloat(max(days.max() ?? 0, 1))
    let step = size.width / 6
    var path = Path()
    var previous = CGPoint.zero
    for (index, count) in days.enumerated() {
      let point = CGPoint(x: CGFloat(index) * step, y: size.height - 1 - CGFloat(count) / peak * (size.height - 6))
      if index == 0 {
        path.move(to: point)
      } else {
        // Horizontal tangents meet at each measurement without overshooting it.
        let mid = (previous.x + point.x) / 2
        path.addCurve(to: point, control1: CGPoint(x: mid, y: previous.y), control2: CGPoint(x: mid, y: point.y))
      }
      previous = point
    }
    return path
  }

  static func area(under curve: Path, in size: CGSize) -> Path {
    var area = curve
    area.addLine(to: CGPoint(x: size.width, y: size.height))
    area.addLine(to: CGPoint(x: 0, y: size.height))
    area.closeSubpath()
    return area
  }

  var body: some View {
    Canvas { context, size in
      let path = Self.curve(days, in: size)
      context.fill(Self.area(under: path, in: size), with: .linearGradient(
        Gradient(colors: [blue.opacity(0.42), blue.opacity(0)]),
        startPoint: .zero, endPoint: CGPoint(x: 0, y: size.height)
      ))
      context.stroke(path, with: .color(blue), lineWidth: 2)
    }
    .mask {
      Rectangle().scaleEffect(x: complete ? 1 : 0, y: 1, anchor: .leading)
        .animation(reduceMotion ? nil : .linear(duration: 0.8), value: complete)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Daily profile views, oldest first")
    .accessibilityValue(days.map { $0.formatted() }.joined(separator: ", "))
    .accessibilityIdentifier("audience-chart")
  }
}

/// The same places as the real screen in still gray, so nothing jumps when the
/// numbers arrive. The pale shape never carries a line, a value or a label.
private struct AudienceLoading: View {
  @ScaledMetric private var heroHeight: CGFloat = 94
  @ScaledMetric private var labelHeight: CGFloat = 20
  private let rows: [(label: CGFloat, bar: CGFloat)] = [(104, 0.75), (86, 0.69), (122, 0.41), (92, 0.27)]

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      VStack(alignment: .leading, spacing: 0) {
        block(128, 13).frame(height: labelHeight)
        block(186, 54).frame(height: heroHeight)
        block(112, 13).frame(height: labelHeight)
      }
      .padding(.horizontal, 20)

      Canvas { context, size in
        let shape = AudienceChart.area(
          under: AudienceChart.curve([18, 21, 19, 37, 40, 62, 100], in: size), in: size)
        context.fill(shape, with: .linearGradient(
          Gradient(colors: [JovieColor.imageForeground.opacity(0.11), .clear]),
          startPoint: .zero, endPoint: CGPoint(x: 0, y: size.height)
        ))
      }
      .frame(height: 200)

      ForEach(rows.indices, id: \.self) { index in
        let row = rows[index]
        VStack(spacing: JovieSpacing.small) {
          HStack {
            block(row.label, 13)
            Spacer()
            block(30, 13)
          }
          .frame(height: 20)
          Capsule()
            .fill(JovieColor.imageForeground.opacity(0.06))
            .overlay {
              Capsule()
                .fill(JovieColor.imageForeground.opacity(0.18))
                .scaleEffect(x: row.bar, y: 1, anchor: .leading)
            }
            .frame(height: 3)
        }
        .padding(.horizontal, 20)
        .frame(height: 58)
      }
    }
    .mask(LinearGradient(
      colors: [JovieColor.imageForeground, JovieColor.imageForeground.opacity(0.55)],
      startPoint: .top, endPoint: .bottom
    ))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Loading audience")
    .accessibilityIdentifier("audience-loading")
  }

  private func block(_ width: CGFloat, _ height: CGFloat) -> some View {
    RoundedRectangle(cornerRadius: 6)
      .fill(JovieColor.imageForeground.opacity(0.08))
      .frame(width: width, height: height)
  }
}

extension EnvironmentValues {
  @Entry var openAudienceProfile: (() -> Void)? = nil
}
