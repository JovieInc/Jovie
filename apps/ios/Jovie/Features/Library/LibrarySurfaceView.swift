import AVKit
import SwiftUI
import UIKit

/// Library homes: Catalog (releases/merch/docs), Collections (auto-bundled
/// takes), Ideas (untagged dumps). Full-width native list. Smart links are
/// not a filter.
struct LibrarySurfaceView: View {
  /// Nil when this launch has no catalog to read, so Catalog is not offered.
  let assets: [LibraryAsset]?
  @Binding var home: LibraryHome
  let onSelectAsset: (LibraryAsset) -> Void
  @State private var filter: LibraryFilter = .all
  @State private var query = ""
  @State private var photoSwipe = PhotoSwipeModel()
  @State private var localVideoAssets: [LibraryAsset] = []
  @State private var openCollection: LibraryCollection?
  @State private var groupByRecordingDay = false
  @State private var collectionSwipeSuppressed = false

  private var activeHome: LibraryHome {
    home.resolved(hasCatalog: assets != nil)
  }

  private var catalogAssets: [LibraryAsset] {
    LibraryFeed.matching(
      LibraryFeed.catalog(assets: assets ?? [], filter: filter),
      query: query
    )
  }

  private var collections: [LibraryCollection] {
    let groups = groupByRecordingDay
      ? LibraryFeed.dailyVlogCollections(from: localVideoAssets)
      : LibraryFeed.collections(from: localVideoAssets)
    return LibraryFeed.matchingCollections(groups, query: query)
  }

  var body: some View {
    ZStack {
      JovieColor.backgroundBase.ignoresSafeArea()

      VStack(alignment: .leading, spacing: 0) {
        if let openCollection {
          collectionHeader(openCollection)
        } else {
          homeSwitcher
          if activeHome == .collections {
            HStack(spacing: 0) {
              searchField
              LibraryCollectionGroupingMenu(groupByRecordingDay: $groupByRecordingDay)
                .padding(.trailing, JovieSpacing.large)
                .padding(.bottom, JovieSpacing.small)
            }
          } else if activeHome != .photos {
            searchField
          }
          if activeHome == .catalog {
            catalogChips
          }
        }

        listBody
      }
    }
    // `.contain` keeps this container out of the child identifier space so
    // home switcher / search keep `library-home-*` and `library-search`.
    // Without it the container identifier overwrites those children and
    // XCUITest cannot find the Catalog switcher (ci:2fa8414a).
    .accessibilityElement(
      children: LibraryControlMetrics.requiresPassthroughAccessibilityContainer
        ? .contain
        : .ignore
    )
    .accessibilityIdentifier(LibraryControlMetrics.accessibilityIdentifier)
    .scrollDismissesKeyboard(.interactively)
    .task {
      await reloadLocalVideos()
    }
  }

  private var listBody: some View {
    Group {
      if let openCollection {
        takeList(openCollection)
      } else {
        switch activeHome {
        case .catalog:
          assetList(catalogAssets, emptyTitle: "No assets in this filter.")
        case .collections:
          collectionList
        case .ideas:
          ideasEmpty
        case .photos:
          PhotoSwipeView(model: photoSwipe)
        }
      }
    }
  }

  private var homeSwitcher: some View {
    HStack(spacing: JovieSpacing.small) {
      ForEach(LibraryHome.available(hasCatalog: assets != nil)) { segment in
        Button {
          home = segment
          openCollection = nil
        } label: {
          LibraryPillLabel(title: segment.title, isSelected: activeHome == segment)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(activeHome == segment ? [.isSelected] : [])
        .accessibilityIdentifier(segment.accessibilityIdentifier)
      }
    }
    .padding(.horizontal, JovieSpacing.large)
    .padding(.top, JovieSpacing.medium)
    .padding(.bottom, JovieSpacing.small)
  }

  private var searchField: some View {
    TextField("Search \(activeHome.title.lowercased())", text: $query)
      .font(JovieFont.body(size: 15))
      .foregroundStyle(JovieColor.textPrimary)
      .padding(.horizontal, JovieSpacing.medium)
      .frame(height: LibraryControlMetrics.minimumTouchTarget)
      .background {
        // 36-pt visual capsule centered in the 44-pt hit container: the
        // accessibility element itself must measure >= 44 pt or XCUITest
        // reports the inner text-field frame and the hit-frame test fails
        // (ci:a4699f7d).
        Capsule()
          .fill(JovieColor.surface1)
          .frame(height: LibraryControlMetrics.searchVisualHeight)
          .overlay {
            Capsule().stroke(JovieColor.borderSubtle, lineWidth: 1)
          }
      }
      .contentShape(Rectangle())
      .padding(.horizontal, JovieSpacing.large)
      .padding(.bottom, JovieSpacing.small)
      .accessibilityIdentifier("library-search")
  }

  private var catalogChips: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: JovieSpacing.small) {
        ForEach(LibraryFilter.catalogChips) { chip in
          Button {
            filter = chip
          } label: {
            LibraryPillLabel(title: chip.title, isSelected: filter == chip)
          }
          .buttonStyle(.plain)
          .accessibilityAddTraits(filter == chip ? [.isSelected] : [])
          .accessibilityIdentifier("library-filter-\(chip.id)")
        }
      }
    }
    .padding(.horizontal, JovieSpacing.large)
    .padding(.bottom, JovieSpacing.small)
    .accessibilityIdentifier("library-filters")
  }

  private func collectionHeader(_ collection: LibraryCollection) -> some View {
    HStack(spacing: JovieSpacing.medium) {
      Button {
        openCollection = nil
      } label: {
        Image(systemName: "chevron.left")
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(JovieColor.textPrimary)
          .frame(
            width: LibraryControlMetrics.minimumTouchTarget,
            height: LibraryControlMetrics.minimumTouchTarget
          )
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Back to collections")
      .accessibilityIdentifier("library-collection-back")

      VStack(alignment: .leading, spacing: 2) {
        Text(collection.name)
          .font(JovieFont.display(size: 20))
          .foregroundStyle(JovieColor.textPrimary)
        Text(collection.subtitle)
          .font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textTertiary)
      }
      Spacer(minLength: 0)
    }
    .padding(.horizontal, JovieSpacing.large)
    .padding(.top, JovieSpacing.small)
    .padding(.bottom, JovieSpacing.small)
  }

  @ViewBuilder
  private func assetList(_ items: [LibraryAsset], emptyTitle: String) -> some View {
    if items.isEmpty {
      emptyState(title: emptyTitle, detail: emptyDetail)
    } else {
      ScrollView {
        LazyVStack(spacing: 0) {
          ForEach(items) { asset in
            LibraryAssetRow(asset: asset) {
              onSelectAsset(asset)
            }
          }
        }
        .padding(.bottom, JovieSpacing.xxLarge)
      }
    }
  }

  private func takeList(_ collection: LibraryCollection) -> some View {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
    let items = !trimmed.isEmpty && collection.name.localizedCaseInsensitiveContains(trimmed)
      ? collection.items
      : LibraryFeed.matching(collection.items, query: query)
    return assetList(items, emptyTitle: "No takes in this collection.")
  }

  private var collectionList: some View {
    Group {
      if collections.isEmpty {
        emptyState(
          title: "No collections yet.",
          detail: groupByRecordingDay
            ? "Saved vlog takes appear here by recording day."
            : "A script and the takes that match it land here together."
        )
      } else {
        ScrollView {
          LazyVStack(spacing: 0) {
            ForEach(collections) { collection in
              Button {
                guard !collectionSwipeSuppressed else { return }
                if !groupByRecordingDay, collection.items.count == 1, let only = collection.items.first {
                  onSelectAsset(only)
                } else {
                  openCollection = collection
                }
              } label: {
                LibraryCollectionRow(collection: collection)
              }
              .buttonStyle(.plain)
              .librarySwipeActivationSuppression($collectionSwipeSuppressed)
              .accessibilityIdentifier("library-collection-\(collection.id)")
            }
          }
          .padding(.bottom, JovieSpacing.xxLarge)
        }
      }
    }
  }

  private var ideasEmpty: some View {
    emptyState(
      title: "No ideas yet.",
      detail: "Rough dumps land here untyped. Say “song idea” to tag one, or we suggest a link when a lyric matches."
    )
  }

  private var emptyDetail: String { activeHome.emptyDetail }

  @ViewBuilder
  private func emptyState(title: String, detail: String) -> some View {
    if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      JovieEmptyState(artwork: .search, title: "Nothing matches “\(query)”")
    } else if (activeHome == .catalog && filter == .all)
      || (activeHome == .collections && assets == nil && !groupByRecordingDay && openCollection == nil) {
      ScrollView {
        JovieEmptyState(
          artwork: .rings, title: "Bring in your work",
          detail: "Jovie finds everything you’ve released."
        )
      }
      .accessibilityIdentifier("library-empty")
    } else {
      contextualEmptyState(title: title, detail: detail)
    }
  }

  private func contextualEmptyState(title: String, detail: String) -> some View {
    VStack(spacing: JovieSpacing.medium) {
      Spacer(minLength: 80)
      Text(title)
        .font(JovieFont.body(size: 16, weight: .medium))
        .foregroundStyle(JovieColor.textSecondary)
      Text(detail)
        .font(JovieFont.body(size: 14))
        .foregroundStyle(JovieColor.textTertiary)
        .multilineTextAlignment(.center)
        .padding(.horizontal, JovieSpacing.xLarge)
      Spacer(minLength: 80)
    }
    .frame(maxWidth: .infinity)
    .accessibilityIdentifier("library-empty")
  }

  private func reloadLocalVideos() async {
    let store = VlogSessionStore.localDocuments()
    let sessions = await Task.detached {
      store.recent()
    }.value
    localVideoAssets = LibraryVlogVideos.assets(from: sessions, store: store)
  }
}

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

private struct LibrarySwipeActivationSuppression: UIGestureRecognizerRepresentable {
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
  fileprivate func librarySwipeActivationSuppression(_ isSuppressed: Binding<Bool>) -> some View {
    gesture(LibrarySwipeActivationSuppression(isSuppressed: isSuppressed))
  }
}

enum LibraryControlMetrics {
  static let minimumTouchTarget: CGFloat = JovieIconButtonStyle.targetSize
  static let searchVisualHeight: CGFloat = 36
  static let accessibilityIdentifier = "library-surface"
  /// `LibrarySurfaceView` must be a passthrough accessibility container
  /// (`.accessibilityElement(children: .contain)`): without it the container
  /// identifier propagates to children and hides `library-home-catalog` /
  /// `library-search` from XCUITest (merge-queue failure ci:2fa8414a).
  static let requiresPassthroughAccessibilityContainer = true
}

private struct LibraryPillLabel: View {
  let title: String
  let isSelected: Bool

  var body: some View {
    Text(title)
      .font(JovieFont.body(size: 13, weight: .semibold))
      .foregroundStyle(isSelected ? JovieColor.backgroundBase : JovieColor.textSecondary)
      .padding(.horizontal, JovieSpacing.medium)
      .padding(.vertical, JovieSpacing.small)
      .background(isSelected ? Color.white : JovieColor.surface1, in: Capsule())
      .frame(minHeight: LibraryControlMetrics.minimumTouchTarget)
      .contentShape(Rectangle())
  }
}

private struct LibraryAssetRow: View {
  let asset: LibraryAsset
  let action: () -> Void
  @State private var swipeActivationSuppressed = false

  var body: some View {
    Button {
      guard !swipeActivationSuppressed else { return }
      action()
    } label: {
      HStack(spacing: JovieSpacing.medium) {
        cover
        VStack(alignment: .leading, spacing: 2) {
          Text(asset.name)
            .font(JovieFont.body(size: 16, weight: .medium))
            .foregroundStyle(JovieColor.textPrimary)
            .lineLimit(1)
          Text(subtitle)
            .font(JovieFont.body(size: 12))
            .foregroundStyle(JovieColor.textTertiary)
            .lineLimit(1)
        }
        Spacer(minLength: 0)
      }
      .padding(.horizontal, JovieSpacing.large)
      .padding(.vertical, 11)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .librarySwipeActivationSuppression($swipeActivationSuppressed)
    .overlay(alignment: .bottom) {
      Rectangle()
        .fill(JovieColor.borderSubtle)
        .frame(height: 1)
        .padding(.leading, 64)
    }
    .accessibilityIdentifier("library-asset-\(asset.id)")
    .accessibilityLabel("\(asset.name), \(asset.typeBadge), \(asset.visibilityBadge)")
  }

  private var subtitle: String {
    var parts = [asset.typeBadge, asset.liveStatLabel]
    if let link = asset.jovieLinkLabel {
      parts.append(link)
    }
    return parts.joined(separator: " · ")
  }

  private var cover: some View {
    ZStack {
      RoundedRectangle(cornerRadius: 4, style: .continuous)
        .fill(JovieColor.surface2)
      if let coverURL = asset.coverURL {
        CachedRemoteImageView(imageURL: coverURL, size: 36) {
          Image(systemName: "photo")
            .foregroundStyle(JovieColor.textTertiary)
        }
        .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
      } else {
        Image(systemName: coverSymbol)
          .font(.system(size: 14, weight: .semibold))
          .foregroundStyle(JovieColor.textTertiary)
      }
    }
    .frame(width: 36, height: 36)
  }

  private var coverSymbol: String {
    asset.type.coverSymbol
  }
}

/// Dedicated library item destination inside the existing left/main/right
/// shell. Not a sheet — rails stay the existing drawer and entity rail.
struct LibraryItemScreen: View {
  let asset: LibraryAsset
  let onBack: () -> Void
  let onEditInChat: (String) -> Void

  @State private var videoPlayer: AVPlayer?
  @State private var didCopyLink = false
  @State private var swipeActivationSuppressed = false

  private var visibilityDetail: String? {
    asset.isPublic ? asset.publicURL : "Only you can see this."
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      backHeader
      ScrollView {
        VStack(alignment: .leading, spacing: JovieSpacing.xLarge) {
          if asset.localVideoURL != nil {
            videoSlot
          }
          identityRow
          actions
        }
        .padding(JovieSpacing.xLarge)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(JovieColor.backgroundBase)
    // `.contain` keeps this container out of the accessibility tree so the
    // back button and friends keep their own identifiers. Without it the
    // container identifier propagates to every child (SwiftUI accessibility
    // inheritance), which hid `library-item-back` from XCUITest and failed
    // the merge queue (ci:901f6f5b1c61b0c7fd39).
    .accessibilityElement(
      children: LibraryItemScreenMetrics.requiresPassthroughAccessibilityContainer
        ? .contain
        : .ignore
    )
    .accessibilityIdentifier(LibraryItemScreenMetrics.accessibilityIdentifier)
    .onAppear {
      if let url = asset.localVideoURL, videoPlayer == nil {
        videoPlayer = AVPlayer(url: url)
      }
    }
    .onDisappear {
      videoPlayer?.pause()
      videoPlayer = nil
    }
  }

  private var backHeader: some View {
    HStack(spacing: JovieSpacing.medium) {
      Button(action: onBack) {
        Image(systemName: "chevron.left")
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(JovieColor.textPrimary)
          .frame(width: 44, height: 44)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Back to library")
      .accessibilityIdentifier(LibraryItemScreenMetrics.backAccessibilityIdentifier)

      VStack(alignment: .leading, spacing: 2) {
        Text(asset.name)
          .font(JovieFont.display(size: 20))
          .foregroundStyle(JovieColor.textPrimary)
          .lineLimit(1)
          .accessibilityIdentifier(LibraryItemScreenMetrics.titleAccessibilityIdentifier)
        Text(asset.typeBadge)
          .font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textTertiary)
      }
      Spacer(minLength: 0)
    }
    .padding(.horizontal, JovieSpacing.large)
    .padding(.top, JovieSpacing.small)
    .padding(.bottom, JovieSpacing.small)
  }

  private var videoSlot: some View {
    ZStack {
      Color.black
      if let videoPlayer {
        VideoPlayer(player: videoPlayer)
      }
    }
    .aspectRatio(LibraryItemScreenMetrics.videoAspect, contentMode: .fit)
    .frame(maxWidth: .infinity)
    .clipShape(RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous))
    .accessibilityIdentifier(LibraryItemScreenMetrics.videoAccessibilityIdentifier)
  }

  private var identityRow: some View {
    HStack(alignment: .top, spacing: JovieSpacing.medium) {
      ZStack {
        RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous)
          .fill(JovieColor.surface2)
        if let coverURL = asset.coverURL {
          CachedRemoteImageView(imageURL: coverURL, size: LibraryItemScreenMetrics.coverSize) {
            coverFallback
          }
          .clipShape(RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous))
        } else {
          coverFallback
        }
      }
      .frame(
        width: LibraryItemScreenMetrics.coverSize,
        height: LibraryItemScreenMetrics.coverSize
      )

      VStack(alignment: .leading, spacing: 4) {
        Text(asset.visibilityBadge)
          .font(JovieFont.body(size: 16, weight: .semibold))
          .foregroundStyle(JovieColor.textPrimary)
        if let detail = visibilityDetail {
          Text(detail)
            .font(JovieFont.body(size: 13))
            .foregroundStyle(JovieColor.textTertiary)
            .lineLimit(1)
        }
        Text(asset.liveStatLabel)
          .font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textTertiary)
          .lineLimit(1)
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, minHeight: LibraryItemScreenMetrics.coverSize, alignment: .leading)
    .padding(JovieSpacing.medium)
    .background(JovieColor.surface1, in: RoundedRectangle(cornerRadius: JovieRadius.large, style: .continuous))
  }

  private var coverFallback: some View {
    Image(systemName: asset.type.coverSymbol)
      .font(.system(size: 22, weight: .semibold))
      .foregroundStyle(JovieColor.textTertiary)
  }

  private var actions: some View {
    VStack(spacing: JovieSpacing.medium) {
      Button {
        guard !swipeActivationSuppressed else { return }
        onEditInChat("Edit \(asset.name) in chat")
      } label: {
        Text("Edit In Chat")
          .frame(maxWidth: .infinity)
      }
      .buttonStyle(JoviePillButtonStyle(filled: true))
      .accessibilityIdentifier("library-item-edit-in-chat")

      if let publicURL = asset.publicURL {
        Button {
          guard !swipeActivationSuppressed else { return }
          UIPasteboard.general.string = publicURL
          didCopyLink = true
        } label: {
          Text(didCopyLink ? "Copied" : "Copy Link")
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(JoviePillButtonStyle(filled: false))
        .accessibilityIdentifier("library-item-copy-link")
      }
    }
    .librarySwipeActivationSuppression($swipeActivationSuppressed)
  }
}
