import CoreImage
import ImageIO
import UniformTypeIdentifiers
import Photos
import UIKit
import Vision

/// One photo in today's deck: Apple's auto-enhance applied on device.
struct PhotoCandidate: Identifiable, Sendable {
  let id: String
  let edited: UIImage
  let original: UIImage
  let originalJPEG: Data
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
  static let lookbackDays = 30
  static let rankerVersion = "v1"
  static let faceWeight = 0.3
  static let maxScored = 120
  static let duplicateDistance: Float = 0.4

  private static let context = CIContext(options: [.useSoftwareRenderer: false])

  static func buildDeck(
    skip: (String) -> Bool,
    limit: Int,
    progress: @escaping @Sendable (String) -> Void
  ) async -> [PhotoCandidate] {
    guard limit > 0 else { return [] }
    let options = PHFetchOptions()
    options.includeHiddenAssets = false
    options.includeAllBurstAssets = true
    options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
    let since = Calendar.current.date(byAdding: .day, value: -lookbackDays, to: Date()) ?? Date()
    options.predicate = NSPredicate(format: "creationDate > %@", since as NSDate)
    let result = PHAsset.fetchAssets(with: .image, options: options)

    var assets: [PHAsset] = []
    for index in 0..<result.count {
      let asset = result.object(at: index)
      if asset.mediaSubtypes.contains(.photoScreenshot) || skip(asset.localIdentifier) { continue }
      assets.append(asset)
      if assets.count >= maxScored { break }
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

    scored.sort {
      if $0.score == $1.score { return $0.asset.localIdentifier < $1.asset.localIdentifier }
      return $0.score > $1.score
    }
    var picked: [Scored] = []
    for candidate in scored {
      let isDuplicate = picked.contains { existing in
        var distance: Float?
        if let a = candidate.print, let b = existing.print {
          var measured: Float = .greatestFiniteMagnitude
          if (try? a.computeDistance(&measured, to: b)) != nil { distance = measured }
        }
        return isNearDuplicate(candidate.asset.burstIdentifier, existing.asset.burstIdentifier, distance: distance)
      }
      if !isDuplicate { picked.append(candidate) }
      if picked.count >= limit { break }
    }

    var deck: [PhotoCandidate] = []
    for (index, pick) in picked.enumerated() {
      if Task.isCancelled { return deck }
      progress("Editing \(index + 1) of \(picked.count)")
      guard let original = image(for: pick.asset, longEdge: 2048),
            let candidate = prepare(id: pick.asset.localIdentifier, original: original, score: pick.score)
      else { continue }
      deck.append(candidate)
    }
    return deck
  }

  static func isNearDuplicate(_ firstBurst: String?, _ secondBurst: String?, distance: Float?) -> Bool {
    if let firstBurst, firstBurst == secondBurst { return true }
    return (distance ?? .infinity) < duplicateDistance
  }

  static func prepare(id: String, original: UIImage, score: Double) -> PhotoCandidate? {
    guard let edit = autoEdit(original),
          let originalJPEG = exportJPEG(original),
          let editedJPEG = exportJPEG(edit.image)
    else { return nil }
    return PhotoCandidate(
      id: id,
      edited: preview(edit.image),
      original: preview(original),
      originalJPEG: originalJPEG,
      editedJPEG: editedJPEG,
      score: score,
      filters: edit.filters
    )
  }

  private static func preview(_ image: UIImage) -> UIImage {
    let longEdge = max(image.size.width, image.size.height)
    guard longEdge > 960 else { return image }
    let scale = 960 / longEdge
    return image.preparingThumbnail(of: CGSize(width: image.size.width * scale, height: image.size.height * scale))
      ?? image
  }

#if DEBUG
  static func fixtureDeck() -> [PhotoCandidate] {
    ["StorefrontMerchSummerRunHoodie", "StorefrontMerchNightDriveTee"].compactMap { name in
      guard let image = UIImage(named: name) else { return nil }
      return prepare(id: name, original: normalized(image), score: 0)
    }
  }
#endif

  /// Synchronous request, so the handler fires exactly once. iCloud
  /// originals are allowed so the camera roll works with Optimize Storage.
  static func image(for asset: PHAsset, longEdge: CGFloat) -> UIImage? {
    let options = PHImageRequestOptions()
    options.isSynchronous = true
    options.deliveryMode = .highQualityFormat
    options.resizeMode = .exact
    options.version = .original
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
    let total = rank(aesthetics: Double(observation.overallScore), faceQuality: Double(faceQuality))
    return (total, print.results?.first)
  }

  static func rank(aesthetics: Double, faceQuality: Double) -> Double {
    aesthetics + faceWeight * faceQuality
  }

  /// Encode fresh pixels so source EXIF, GPS and other metadata cannot travel.
  static func exportJPEG(_ image: UIImage) -> Data? {
    guard let pixels = image.cgImage, max(pixels.width, pixels.height) <= 4096 else { return nil }
    let data = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(
      data as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil
    ) else { return nil }
    CGImageDestinationAddImage(
      destination, pixels, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary
    )
    guard CGImageDestinationFinalize(destination) else { return nil }
    return data as Data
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
