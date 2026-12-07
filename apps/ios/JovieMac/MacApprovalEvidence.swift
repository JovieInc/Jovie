import AppKit
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

struct MacApprovalEvidenceKey: Hashable, Sendable {
  let workspace: MobileWorkspaceMode
  let cardID: String
  let revision: String
  let path: String?

  init(workspace: MobileWorkspaceMode, cardID: String, revision: String, path: String? = nil) {
    self.workspace = workspace
    self.cardID = cardID
    self.revision = revision
    self.path = path
  }
}

/// Holds one decoded raster for the selection. The caller owns authorization and supplies the bytes.
@MainActor
@Observable
final class MacApprovalEvidence {
  enum Phase: Equatable {
    case loading, ready, unavailable
  }

  private var key: MacApprovalEvidenceKey?
  private var phase: Phase = .loading
  private var bitmap: CGImage?
  @ObservationIgnored private var generation = 0

  func phase(for requested: MacApprovalEvidenceKey) -> Phase {
    key == requested ? phase : .loading
  }

  func image(for requested: MacApprovalEvidenceKey) -> CGImage? {
    key == requested ? bitmap : nil
  }

  func clear() {
    generation += 1
    key = nil
    bitmap = nil
    phase = .loading
  }

  func display(
    _ requested: MacApprovalEvidenceKey?,
    read: @MainActor (MacApprovalEvidenceKey) async throws -> Data
  ) async {
    if let requested, requested == key, phase == .ready { return }
    clear()
    guard let requested else { return }
    let generationAtStart = generation
    key = requested

    let bytes = try? await read(requested)
    guard generationAtStart == generation, !Task.isCancelled else { return }
    let decoded: CGImage?
    if let bytes {
      decoded = await Task.detached(priority: .userInitiated) {
        MacApprovalRaster.decode(bytes)
      }.value
    } else {
      decoded = nil
    }
    guard generationAtStart == generation, !Task.isCancelled else { return }
    bitmap = decoded
    phase = decoded == nil ? .unavailable : .ready
  }
}

struct MacApprovalEvidenceSlot: View {
  let key: MacApprovalEvidenceKey?
  let evidence: MacApprovalEvidence

  var body: some View {
    if let key {
      ZStack {
        JovieColor.surface2
        if let bitmap = evidence.image(for: key) {
          Image(bitmap, scale: 1, label: Text("Approval screenshot"))
            .resizable()
            .scaledToFit()
        } else {
          Label(evidence.phase(for: key) == .loading ? "Loading image" : "Image unavailable",
                systemImage: "photo")
            .foregroundStyle(JovieColor.textSecondary)
        }
      }
      .frame(height: 182)
      .clipShape(RoundedRectangle(cornerRadius: JovieRadius.medium))
    }
  }
}

enum MacApprovalRaster {
  static func decode(_ data: Data) -> CGImage? {
    guard !data.isEmpty, data.count <= 12 * 1024 * 1024,
          let source = CGImageSourceCreateWithData(
            data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary
          ),
          let type = CGImageSourceGetType(source),
          [UTType.png.identifier, UTType.jpeg.identifier].contains(type as String),
          CGImageSourceGetCount(source) == 1,
          let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = properties[kCGImagePropertyPixelWidth] as? Int,
          let height = properties[kCGImagePropertyPixelHeight] as? Int,
          (1...8192).contains(width), (1...8192).contains(height),
          width * height <= 32_000_000 else { return nil }

    // The card is 620 pt wide. Decode to roughly its Retina display size.
    return CGImageSourceCreateThumbnailAtIndex(source, 0, [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: 1280,
      kCGImageSourceShouldCacheImmediately: true,
    ] as CFDictionary)
  }
}

#if DEBUG
enum MacApprovalEvidenceFixture {
  @MainActor
  static func png() throws -> Data {
    let renderer = ImageRenderer(content:
      VStack(alignment: .leading, spacing: JovieSpacing.medium) {
        Label("Synthetic screenshot", systemImage: "rectangle.split.2x1")
          .font(JovieFont.body(size: 13))
          .foregroundStyle(JovieColor.textSecondary)
        Text("Layout review")
          .font(JovieFont.display(size: 25))
        Text("Approval above the composer")
          .font(JovieFont.body(size: 15))
      }
      .foregroundStyle(JovieColor.textPrimary)
      .padding(JovieSpacing.xLarge)
      .frame(width: 440, height: 182, alignment: .leading)
      .background(JovieColor.surface1)
    )
    renderer.scale = 2
    guard let image = renderer.cgImage,
          let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else {
      throw CocoaError(.fileReadCorruptFile)
    }
    return png
  }
}
#endif
