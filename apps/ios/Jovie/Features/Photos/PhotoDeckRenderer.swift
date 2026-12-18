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
  /// What Vision measured, and where this photo ranked among those scored.
  let breakdown: PhotoScore
  let rank: Int
}

/// Today's deck plus the receipt for how it was picked.
struct PhotoDeckBuild: Sendable {
  let deck: [PhotoCandidate]
  let summary: PhotoDeckSummary
}

/// Picks the best photos, newest first across the whole library, and edits
/// them, entirely on device.
/// Ranking: Vision aesthetics (utility shots and weak shots dropped) plus
/// face capture quality, with near-duplicates collapsed by feature print.
/// Every photo is scored before it can be picked; the summary counts each
/// drop so the screen can show what was checked. Edit:
/// Core Image auto adjustment, no red-eye, no crop (art-direction canon:
/// natural, very Apple, no LUTs).
enum PhotoDeckRenderer {
  static let engine = "coreimage-auto/v1"
  static let deckSize = 15
  /// The header's "recent" window. The deck itself reaches into the whole
  /// library, newest first, so it never runs dry after a month of swipes.
  static let lookbackDays = 30
  static let rankerVersion = "v2"
  static let faceWeight = 0.3
  static let maxScored = 120
  static let duplicateDistance: Float = 0.4
  /// Vision aesthetics floor (-1...1). Below it a photo is a weak shot and
  /// never reaches the deck, even when that leaves the deck short.
  static let minAesthetics = -0.3

  private static let context = CIContext(options: [.useSoftwareRenderer: false])

  static func buildDeck(
    skip: (String) -> Bool,
    limit: Int,
    now: Date = Date(),
    progress: @escaping @Sendable (String) -> Void
  ) async -> PhotoDeckBuild {
    let recentSince = Calendar.current.date(byAdding: .day, value: -lookbackDays, to: now) ?? now
    var summary = PhotoDeckSummary(since: recentSince, until: now)
    // The whole library, newest first: recent photos come up first and the
    // deck keeps reaching back once they are swiped.
    let options = PHFetchOptions()
    options.includeHiddenAssets = false
    options.includeAllBurstAssets = true
    options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
    let result = PHAsset.fetchAssets(with: .image, options: options)
    summary.found = result.count
    summary.limitedAccess = PHPhotoLibrary.authorizationStatus(for: .readWrite) == .limited
    summary.recent = PHAsset.fetchAssets(
      with: .image,
      options: {
        let recent = PHFetchOptions()
        recent.includeHiddenAssets = false
        recent.predicate = NSPredicate(format: "creationDate > %@", recentSince as NSDate)
        return recent
      }()
    ).count
    guard limit > 0 else {
      summary.dailyLimitReached = true
      return PhotoDeckBuild(deck: [], summary: summary)
    }

    let selection = PhotoDeckSelection.select(
      count: result.count,
      maxScored: maxScored,
      isScreenshot: { result.object(at: $0).mediaSubtypes.contains(.photoScreenshot) },
      isDecided: { skip(result.object(at: $0).localIdentifier) }
    )
    summary.screenshots = selection.screenshots
    summary.alreadySwiped = selection.alreadySwiped
    summary.walked = selection.walked
    let assets = selection.indices.map { result.object(at: $0) }

    struct Scored {
      let asset: PHAsset
      let score: PhotoScore
      let print: VNFeaturePrintObservation?
    }

    var scored: [Scored] = []
    for (index, asset) in assets.enumerated() {
      if Task.isCancelled { return PhotoDeckBuild(deck: [], summary: summary) }
      progress("Scoring photo \(index + 1) of \(assets.count), newest first")
      guard let thumb = image(for: asset, longEdge: 512),
            let cg = thumb.cgImage
      else {
        summary.unreadable += 1
        continue
      }
      switch score(cg) {
      case .unreadable:
        summary.unreadable += 1
      case .document:
        summary.checked += 1
        summary.documents += 1
      case let .scored(photoScore, print):
        summary.checked += 1
        if passesQualityFloor(photoScore) {
          scored.append(Scored(asset: asset, score: photoScore, print: print))
        } else {
          summary.weak += 1
        }
      }
    }

    scored.sort {
      if $0.score.total == $1.score.total { return $0.asset.localIdentifier < $1.asset.localIdentifier }
      return $0.score.total > $1.score.total
    }
    var picked: [(scored: Scored, rank: Int)] = []
    for (position, candidate) in scored.enumerated() {
      if picked.count >= limit { break }
      let isDuplicate = picked.contains { existing in
        var distance: Float?
        if let a = candidate.print, let b = existing.scored.print {
          var measured: Float = .greatestFiniteMagnitude
          if (try? a.computeDistance(&measured, to: b)) != nil { distance = measured }
        }
        return isNearDuplicate(
          candidate.asset.burstIdentifier,
          existing.scored.asset.burstIdentifier,
          distance: distance
        )
      }
      if isDuplicate {
        summary.duplicates += 1
      } else {
        picked.append((scored: candidate, rank: position + 1))
      }
    }

    var deck: [PhotoCandidate] = []
    for (index, pick) in picked.enumerated() {
      if Task.isCancelled { break }
      progress("Editing \(index + 1) of \(picked.count) picks")
      guard let original = image(for: pick.scored.asset, longEdge: 2048),
            let candidate = prepare(
              id: pick.scored.asset.localIdentifier,
              original: original,
              breakdown: pick.scored.score,
              rank: pick.rank
            )
      else { continue }
      deck.append(candidate)
    }
    summary.picked = deck.count
    return PhotoDeckBuild(deck: deck, summary: summary)
  }

  static func passesQualityFloor(_ score: PhotoScore) -> Bool {
    score.aesthetics >= minAesthetics
  }

  static func isNearDuplicate(_ firstBurst: String?, _ secondBurst: String?, distance: Float?) -> Bool {
    if let firstBurst, firstBurst == secondBurst { return true }
    return (distance ?? .infinity) < duplicateDistance
  }

  static func prepare(id: String, original: UIImage, breakdown: PhotoScore, rank: Int) -> PhotoCandidate? {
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
      score: breakdown.total,
      filters: edit.filters,
      breakdown: breakdown,
      rank: rank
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
  static func fixtureDeck(now: Date = Date()) -> PhotoDeckBuild {
    let names = ["StorefrontMerchSummerRunHoodie", "StorefrontMerchNightDriveTee"]
    let scores = [PhotoScore(aesthetics: 0.62, faceQuality: nil), PhotoScore(aesthetics: 0.41, faceQuality: 0.74)]
    let deck = names.enumerated().compactMap { index, name -> PhotoCandidate? in
      guard let image = UIImage(named: name) else { return nil }
      return prepare(id: name, original: normalized(image), breakdown: scores[index], rank: index + 1)
    }
    var summary = PhotoDeckSummary(
      since: Calendar.current.date(byAdding: .day, value: -lookbackDays, to: now) ?? now,
      until: now
    )
    summary.found = 9
    summary.recent = 9
    summary.walked = 9
    summary.screenshots = 2
    summary.checked = 7
    summary.documents = 1
    summary.duplicates = 2
    summary.weak = 2
    summary.picked = deck.count
    return PhotoDeckBuild(deck: deck, summary: summary)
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

  enum ScoreOutcome {
    case unreadable
    case document
    case scored(PhotoScore, VNFeaturePrintObservation?)
  }

  private static func score(_ image: CGImage) -> ScoreOutcome {
    let aesthetics = VNCalculateImageAestheticsScoresRequest()
    let faces = VNDetectFaceCaptureQualityRequest()
    let print = VNGenerateImageFeaturePrintRequest()
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    do {
      try handler.perform([aesthetics, faces, print])
    } catch {
      return .unreadable
    }
    guard let observation = aesthetics.results?.first else { return .unreadable }
    if observation.isUtility { return .document }
    let faceQuality = (faces.results ?? []).compactMap(\.faceCaptureQuality).max().map(Double.init)
    return .scored(
      PhotoScore(aesthetics: Double(observation.overallScore), faceQuality: faceQuality),
      print.results?.first
    )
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
