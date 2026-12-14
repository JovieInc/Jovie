import SwiftUI

struct LibraryCollectionGroupingMenu: View {
  @Binding var groupByRecordingDay: Bool

  var body: some View {
    Menu {
      Picker("Group collections by", selection: $groupByRecordingDay) {
        Text("Script").tag(false)
        Text("Recording day").tag(true)
      }
      .pickerStyle(.inline)
    } label: {
      Image(systemName: "line.3.horizontal.decrease.circle")
        .foregroundStyle(JovieColor.textPrimary)
        .frame(
          width: LibraryControlMetrics.minimumTouchTarget,
          height: LibraryControlMetrics.minimumTouchTarget
        )
        .contentShape(Rectangle())
    }
    .accessibilityLabel("Group collections by")
    .accessibilityValue(groupByRecordingDay ? "Recording day" : "Script")
    .accessibilityIdentifier("library-collection-grouping")
  }
}

struct LibraryCollectionRow: View {
  let collection: LibraryCollection

  var body: some View {
    HStack(spacing: JovieSpacing.medium) {
      RoundedRectangle(cornerRadius: 4, style: .continuous)
        .fill(JovieColor.surface2)
        .frame(width: 48, height: 32)
        .overlay {
          Image(systemName: "square.stack")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(JovieColor.textTertiary)
        }
      VStack(alignment: .leading, spacing: 2) {
        Text(collection.name)
          .font(JovieFont.body(size: 16, weight: .medium))
          .foregroundStyle(JovieColor.textPrimary)
          .lineLimit(1)
        Text(collection.subtitle)
          .font(JovieFont.body(size: 12))
          .foregroundStyle(JovieColor.textTertiary)
      }
      Spacer(minLength: 0)
      Text("\(collection.count)")
        .font(JovieFont.body(size: 13))
        .foregroundStyle(JovieColor.textTertiary)
    }
    .padding(.horizontal, JovieSpacing.large)
    .padding(.vertical, 11)
    .overlay(alignment: .bottom) {
      Rectangle()
        .fill(JovieColor.borderSubtle)
        .frame(height: 1)
        .padding(.leading, 76)
    }
    .accessibilityLabel("\(collection.name), \(collection.subtitle)")
  }
}
