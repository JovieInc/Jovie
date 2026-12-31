import SwiftUI

/// Calendar surface for the primary tab bar (JOV-3632). Consumes the mobile
/// action-loop calendar payload when loaded; otherwise shows a stable skeleton.
struct CalendarSurfaceView: View {
  let response: MobileActionLoopCalendarResponse?
  let isLoading: Bool
  let isOffline: Bool
  var savedAt: Date?
  let onRetry: () async -> Void
  let onAskJovie: (String) -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: JovieSpacing.xLarge) {
        header
        content
      }
      .padding(JovieSpacing.large)
    }
    .accessibilityIdentifier("calendar-surface")
    .safeAreaInset(edge: .bottom, spacing: 0) {
      if isOffline, response != nil {
        JovieBar(state: .offline(SavedContentAge.fact("This is", from: savedAt)), ask: { EmptyView() })
      } else if !isEmpty && !showsRetry {
        Button("Ask Jovie") {
          if let response { onAskJovie(response.chatPrompt) }
        }
        .buttonStyle(JoviePillButtonStyle(filled: false))
        .accessibilityIdentifier("calendar-ask-jovie")
        .disabled(response == nil)
        .padding(.horizontal, JovieSpacing.large)
        .padding(.vertical, JovieSpacing.small)
        .background(JovieColor.backgroundBase)
      }
    }
    .background(JovieColor.backgroundBase.ignoresSafeArea())
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: JovieSpacing.small) {
      Text(response?.rangeLabel ?? "Calendar")
        .font(JovieFont.display(size: 22))
        .foregroundStyle(JovieColor.textPrimary)

      Text(headerSubtitle)
        .font(JovieFont.body(size: 13, weight: .medium))
        .foregroundStyle(JovieColor.textSecondary)
        .frame(maxWidth: .infinity, minHeight: 18, alignment: .leading)
        .opacity(headerSubtitle.trimmingCharacters(in: .whitespaces).isEmpty ? 0 : 1)
        .accessibilityHidden(headerSubtitle.trimmingCharacters(in: .whitespaces).isEmpty)
    }
  }

  private var headerSubtitle: String {
    if let pending = response?.pendingReviewCount, pending > 0 {
      return "\(pending) pending review"
    }
    return " "
  }

  private var isEmpty: Bool {
    guard let response else { return false }
    return response.upcomingEvents.isEmpty
      && response.pendingEvents.isEmpty
      && response.upcomingReleases.isEmpty
  }

  private var showsRetry: Bool { response == nil && !isLoading }

  @ViewBuilder
  private var content: some View {
    if let response {
      if isEmpty {
        JovieEmptyState(
          artwork: .date(dimmed: false), title: "Nothing coming up",
          detail: "Shows and releases land here.",
          action: .init(label: "Add something", id: "calendar-ask-jovie") {
            onAskJovie(response.chatPrompt)
          }
        )
      } else {
        if !response.upcomingEvents.isEmpty {
          section(title: "Upcoming Events") {
            ForEach(response.upcomingEvents) { event in
              CalendarEventRow(event: event)
            }
          }
        }
        if !response.pendingEvents.isEmpty {
          section(title: "Needs Confirmation") {
            ForEach(response.pendingEvents) { event in
              CalendarEventRow(event: event)
            }
          }
        }
        if !response.upcomingReleases.isEmpty {
          section(title: "Releases") {
            ForEach(response.upcomingReleases) { release in
              CalendarReleaseRow(release: release)
            }
          }
        }
      }
    } else if isLoading {
      skeleton
    } else {
      JovieEmptyState(
        artwork: .date(dimmed: true), title: "Calendar didn’t load",
        detail: "Your dates are safe. Check your connection.",
        action: .init(label: "Try again", id: "calendar-retry") {
          Task { await onRetry() }
        }
      )
    }
  }

  private var skeleton: some View {
    VStack(spacing: JovieSpacing.small) {
      ForEach(0..<4, id: \.self) { _ in
        RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous)
          .fill(JovieColor.surface1)
          .frame(height: 72)
      }
    }
    .accessibilityHidden(true)
  }

  private func section<Content: View>(
    title: String,
    @ViewBuilder content: () -> Content
  ) -> some View {
    VStack(alignment: .leading, spacing: JovieSpacing.small) {
      Text(title)
        .font(JovieFont.body(size: 13, weight: .semibold))
        .foregroundStyle(JovieColor.textTertiary)
      content()
    }
  }
}

private struct CalendarEventRow: View {
  let event: MobileActionLoopCalendarEventItem

  var body: some View {
    VStack(alignment: .leading, spacing: JovieSpacing.xSmall) {
      Text(event.title)
        .font(JovieFont.body(size: 16, weight: .semibold))
        .foregroundStyle(JovieColor.textPrimary)
        .fixedSize(horizontal: false, vertical: true)
      Text(event.subtitle)
        .font(JovieFont.body(size: 13))
        .foregroundStyle(JovieColor.textTertiary)
        .fixedSize(horizontal: false, vertical: true)
      HStack(spacing: JovieSpacing.small) {
        Text(event.eventType.capitalized)
          .font(JovieFont.body(size: 11, weight: .semibold))
          .foregroundStyle(JovieColor.textSecondary)
        if let badge = event.statusBadge {
          Text(badge)
            .font(JovieFont.body(size: 11, weight: .semibold))
            .foregroundStyle(JovieColor.textSecondary)
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(JovieSpacing.medium)
    .background(JovieColor.surface1, in: RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous))
    .accessibilityIdentifier("calendar-event-\(event.id)")
  }
}

private struct CalendarReleaseRow: View {
  let release: MobileActionLoopCalendarReleaseItem

  var body: some View {
    HStack(spacing: JovieSpacing.medium) {
      RoundedRectangle(cornerRadius: JovieRadius.medium, style: .continuous)
        .fill(JovieColor.surface2)
        .frame(width: 48, height: 48)
        .overlay {
          Image(systemName: "opticaldisc")
            .foregroundStyle(JovieColor.textTertiary)
        }

      VStack(alignment: .leading, spacing: JovieSpacing.xSmall) {
        Text(release.title)
          .font(JovieFont.body(size: 16, weight: .semibold))
          .foregroundStyle(JovieColor.textPrimary)
          .fixedSize(horizontal: false, vertical: true)
        Text(release.status.capitalized)
          .font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textTertiary)
      }
      Spacer(minLength: 0)
    }
    .padding(JovieSpacing.medium)
    .background(JovieColor.surface1, in: RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous))
    .accessibilityIdentifier("calendar-release-\(release.id)")
  }
}
