import SwiftUI
import UIKit

/// Mini landing page for a referenced entity (JOV-3634). Opens from chip tap
/// or right-edge swipe when a recent entity is available.
struct EntityContextItem: Identifiable, Equatable, Hashable, Sendable {
  let kind: MobileChatEntityKind
  let entityID: String
  let label: String

  var id: String { "\(kind.rawValue):\(entityID)" }

  static func fromLibraryAsset(_ asset: LibraryAsset) -> EntityContextItem {
    let kind: MobileChatEntityKind
    switch asset.type {
    case .release:
      kind = .release
    case .merch, .smartLink, .photo, .press, .video:
      kind = .track
    }
    return EntityContextItem(kind: kind, entityID: asset.id, label: asset.name)
  }

  var title: String { label }

  var kindTitle: String {
    switch kind {
    case .release: return "Release"
    case .artist: return "Artist"
    case .track: return "Track"
    case .event: return "Event"
    }
  }

  var publicURL: String {
    "https://jov.ie/e/\(kind.rawValue)/\(entityID)"
  }

  var coverURL: URL? {
    MobileChatEntityThumbnailResolver.thumbnailURL(kind: kind, id: entityID)
  }
}

struct EntityContextSheet: View {
  let item: EntityContextItem
  let onEditInChat: (String) -> Void
  let onDismiss: () -> Void

  @State private var isPublic: Bool
  @State private var didCopyLink = false

  init(
    item: EntityContextItem,
    isPublicInitially: Bool = true,
    onEditInChat: @escaping (String) -> Void,
    onDismiss: @escaping () -> Void
  ) {
    self.item = item
    self.onEditInChat = onEditInChat
    self.onDismiss = onDismiss
    _isPublic = State(initialValue: isPublicInitially)
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: JovieSpacing.xLarge) {
          header
          visibilityRow
          actions
        }
        .padding(JovieSpacing.xLarge)
      }
      .background(JovieColor.backgroundBase)
      .navigationTitle(item.kindTitle)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Done", action: onDismiss)
            .font(JovieFont.body(size: 16, weight: .semibold))
            .accessibilityIdentifier("entity-sheet-done")
        }
      }
    }
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    .presentationBackground(JovieColor.backgroundBase)
    .accessibilityIdentifier("entity-context-sheet")
  }

  private var header: some View {
    HStack(spacing: JovieSpacing.medium) {
      ZStack {
        RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous)
          .fill(JovieColor.surface1)
        if let coverURL = item.coverURL {
          CachedRemoteImageView(imageURL: coverURL, size: 72) {
            accentDot
          }
          .clipShape(RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous))
        } else {
          accentDot
        }
      }
      .frame(width: 72, height: 72)

      VStack(alignment: .leading, spacing: JovieSpacing.xSmall) {
        Text(item.title)
          .font(JovieFont.display(size: 22))
          .foregroundStyle(JovieColor.textPrimary)
          .lineLimit(2)
          .accessibilityIdentifier("entity-sheet-title")

        Text(item.kindTitle)
          .font(JovieFont.body(size: 14, weight: .medium))
          .foregroundStyle(JovieColor.textSecondary)
      }
      Spacer(minLength: 0)
    }
  }

  private var accentDot: some View {
    Circle()
      .fill(JovieColor.EntityAccent.color(for: item.kind).opacity(0.35))
      .padding(18)
  }

  private var visibilityRow: some View {
    HStack {
      VStack(alignment: .leading, spacing: 4) {
        Text(isPublic ? "Public" : "Private")
          .font(JovieFont.body(size: 16, weight: .semibold))
          .foregroundStyle(JovieColor.textPrimary)
        Text(isPublic ? item.publicURL : "Only you can see this.")
          .font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textTertiary)
          .lineLimit(1)
      }
      Spacer()
      Toggle("", isOn: $isPublic)
        .labelsHidden()
        .tint(JovieColor.accent)
        .accessibilityIdentifier("entity-sheet-public-toggle")
        .accessibilityLabel(isPublic ? "Public" : "Private")
    }
    .padding(JovieSpacing.medium)
    .background(JovieColor.surface1, in: RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous))
  }

  private var actions: some View {
    VStack(spacing: JovieSpacing.medium) {
      Button {
        onEditInChat("Edit \(item.title) in chat")
      } label: {
        Text("Edit In Chat")
          .frame(maxWidth: .infinity)
      }
      .buttonStyle(JoviePillButtonStyle(filled: true))
      .accessibilityIdentifier("entity-sheet-edit-in-chat")

      Button {
        UIPasteboard.general.string = item.publicURL
        didCopyLink = true
      } label: {
        Text(didCopyLink ? "Copied" : "Copy Link")
          .frame(maxWidth: .infinity)
      }
      .buttonStyle(JoviePillButtonStyle(filled: false))
      .accessibilityIdentifier("entity-sheet-copy-link")
    }
  }
}

struct AppShellRightRail: View {
  let item: EntityContextItem?
  let onTalk: () -> Void
  let onEditInChat: (String) -> Void
  let onClose: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: JovieSpacing.large) {
      HStack {
        Text(item?.kindTitle ?? "Context")
          .font(JovieFont.display(size: 22))
          .foregroundStyle(JovieColor.textPrimary)
        Spacer()
        Button("Done", action: onClose)
          .font(JovieFont.body(size: 16, weight: .semibold))
          .accessibilityIdentifier("shell-rail-done")
      }

      if let item {
        Text(item.title)
          .font(JovieFont.body(size: 18, weight: .semibold))
          .foregroundStyle(JovieColor.textPrimary)
          .accessibilityIdentifier("entity-sheet-title")

        Button("Edit in chat") {
          onEditInChat("Tell me more about \(item.label).")
        }
        .buttonStyle(JoviePillButtonStyle(filled: true))
        .accessibilityIdentifier("entity-rail-edit-in-chat")
      } else {
        Text("Open an entity in chat, or start Talk from here.")
          .font(JovieFont.body(size: 16))
          .foregroundStyle(JovieColor.textSecondary)

        Button("Talk", action: onTalk)
          .buttonStyle(JoviePillButtonStyle(filled: true))
          .accessibilityRepresentation {
            Button("Talk", action: onTalk)
              .accessibilityIdentifier("shell-rail-talk")
          }
      }

      Spacer(minLength: 0)
    }
    .padding(JovieSpacing.large)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(JovieColor.backgroundBase)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("shell-right-rail")
  }
}
