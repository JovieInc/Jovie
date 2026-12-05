import CoreImage
import Photos
import UIKit
import Vision

/// One photo in today's deck: Apple's auto-enhance applied on device.
struct PhotoCandidate: Identifiable {
  let id: String
  let edited: UIImage
  let original: UIImage
  let editedJPEG: Data
  let score: Double
  let filters: [String]
}

/// Picks the best recent photos and edits them, entirely on device.
/// Ranking: Vision aesthetics (utility shots dropped) plus face capture
/// quality, with near-duplicates collapsed by feature print. Edit:
/// Core Image auto adjustment, no red-eye, no crop (art-direction canon:
/// natural, very Apple, no LUTs).
enum PhotoDeckRenderer {
  static let engine = "coreimage-auto/v1"
  static let deckSize = 15
  static let lookbackDays = 14
  static let maxScored = 120
  static let duplicateDistance: Float = 0.4

  private static let context = CIContext(options: [.useSoftwareRenderer: false])

  static func buildDeck(
    skip: (String) -> Bool,
    progress: @escaping @Sendable (String) -> Void
  ) async -> [PhotoCandidate] {
    let options = PHFetchOptions()
    options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
    let since = Calendar.current.date(byAdding: .day, value: -lookbackDays, to: Date()) ?? Date()
    options.predicate = NSPredicate(format: "creationDate > %@", since as NSDate)
    let result = PHAsset.fetchAssets(with: .image, options: options)

    var assets: [PHAsset] = []
    result.enumerateObjects { asset, _, stop in
      if asset.mediaSubtypes.contains(.photoScreenshot) { return }
      if skip(asset.localIdentifier) { return }
      assets.append(asset)
      if assets.count >= maxScored { stop.pointee = true }
    }

    struct Scored {
      let asset: PHAsset
      let score: Double
      let print: VNFeaturePrintObservation?
    }

    var scored: [Scored] = []
    for (index, asset) in assets.enumerated() {
      if Task.isCancelled { return [] }
      progress("Looking at \(index + 1) of \(assets.count) recent photos")
      guard let thumb = image(for: asset, longEdge: 512),
            let cg = thumb.cgImage
      else { continue }
      guard let result = score(cg) else { continue }
      scored.append(Scored(asset: asset, score: result.score, print: result.print))
    }

    scored.sort { $0.score > $1.score }
    var picked: [Scored] = []
    for candidate in scored {
      let isDuplicate = picked.contains { existing in
        guard let a = candidate.print, let b = existing.print else { return false }
        var distance: Float = .greatestFiniteMagnitude
        try? a.computeDistance(&distance, to: b)
        return distance < duplicateDistance
      }
      if !isDuplicate { picked.append(candidate) }
      if picked.count >= deckSize { break }
    }

    var deck: [PhotoCandidate] = []
    for (index, pick) in picked.enumerated() {
      if Task.isCancelled { return deck }
      progress("Editing \(index + 1) of \(picked.count)")
      guard let original = image(for: pick.asset, longEdge: 2048),
            let edit = autoEdit(original),
            let jpeg = edit.image.jpegData(compressionQuality: 0.92)
      else { continue }
      deck.append(
        PhotoCandidate(
          id: pick.asset.localIdentifier,
          edited: edit.image,
          original: original,
          editedJPEG: jpeg,
          score: pick.score,
          filters: edit.filters
        )
      )
    }
    return deck
  }

  /// Synchronous request, so the handler fires exactly once. iCloud
  /// originals are allowed so the camera roll works with Optimize Storage.
  static func image(for asset: PHAsset, longEdge: CGFloat) -> UIImage? {
    let options = PHImageRequestOptions()
    options.isSynchronous = true
    options.deliveryMode = .highQualityFormat
    options.resizeMode = .fast
    options.isNetworkAccessAllowed = true
    var output: UIImage?
    PHImageManager.default().requestImage(
      for: asset,
      targetSize: CGSize(width: longEdge, height: longEdge),
      contentMode: .aspectFit,
      options: options
    ) { image, _ in
      output = image
    }
    return output.map(normalized)
  }

  /// Bakes orientation into the pixels so Vision and Core Image see the
  /// photo upright.
  private static func normalized(_ image: UIImage) -> UIImage {
    if image.imageOrientation == .up { return image }
    let format = UIGraphicsImageRendererFormat.default()
    format.scale = image.scale
    return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: image.size))
    }
  }

  private static func score(_ image: CGImage) -> (score: Double, print: VNFeaturePrintObservation?)? {
    let aesthetics = VNCalculateImageAestheticsScoresRequest()
    let faces = VNDetectFaceCaptureQualityRequest()
    let print = VNGenerateImageFeaturePrintRequest()
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    do {
      try handler.perform([aesthetics, faces, print])
    } catch {
      return nil
    }
    guard let observation = aesthetics.results?.first else { return nil }
    if observation.isUtility { return nil }
    let faceQuality = (faces.results ?? []).compactMap(\.faceCaptureQuality).max() ?? 0
    let total = Double(observation.overallScore) + 0.3 * Double(faceQuality)
    return (total, print.results?.first)
  }

  static func autoEdit(_ image: UIImage) -> (image: UIImage, filters: [String])? {
    guard let cg = image.cgImage else { return nil }
    var working = CIImage(cgImage: cg)
    let filters = working.autoAdjustmentFilters(options: [
      .redEye: false,
      .crop: false,
      .level: false,
    ])
    for filter in filters {
      filter.setValue(working, forKey: kCIInputImageKey)
      if let output = filter.outputImage { working = output }
    }
    guard let rendered = context.createCGImage(working, from: working.extent) else { return nil }
    return (UIImage(cgImage: rendered, scale: image.scale, orientation: .up), filters.map(\.name))
  }
}
