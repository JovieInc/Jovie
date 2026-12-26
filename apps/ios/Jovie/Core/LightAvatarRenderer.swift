import Foundation
#if canImport(UIKit)
import UIKit
#endif

/// JOV-17708. Only the stable artist profile ID contributes to the pattern.
struct LightAvatarRenderer: Hashable, Sendable {
  let hashValue32: UInt32
  let underInitials: Bool
  var hue: Hue { Hue.allCases[Int(hashValue32 % 3)] }

  init(id: String, underInitials: Bool) {
    var h: UInt32 = 2166136261
    for scalar in id.unicodeScalars {
      h = (h ^ scalar.value) &* 16777619
    }
    h = (h ^ (h >> 16)) &* 0x85ebca6b
    hashValue32 = h ^ (h >> 13)
    self.underInitials = underInitials
  }

  static func initials(for name: String?) -> String? {
    let words = (name ?? "").split(whereSeparator: \.isWhitespace)
    let normalized = words.joined(separator: " ").lowercased()
    switch normalized {
    case "", "visitor", "subscriber", "promo subscriber", "email subscriber",
      "sms subscriber", "spotify listener", "customer":
      return nil
    default:
      guard !normalized.contains("@"), let first = words.first?.first, first.isLetter else {
        return nil
      }
      var letters = String(first)
      if words.count > 1, let last = words.last?.first, last.isLetter {
        letters.append(last)
      }
      return String(letters.uppercased().prefix(2))
    }
  }

  private static func smooth(_ a: Double, _ b: Double, _ x: Double) -> Double {
    let t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }

  typealias Field = (Double, Double) -> Double

  private static func field(seed: UInt32) -> Field {
    var state = seed
    func random() -> Double {
      state &+= 0x6d2b79f5
      var t = (state ^ (state >> 15)) &* (1 | state)
      t = (t &+ ((t ^ (t >> 7)) &* (61 | t))) ^ t
      return Double(t ^ (t >> 14)) / 4294967296
    }

    let tau = 2 * Double.pi
    var warps: [(Double, Double, Double, Double)] = []
    for index in 1...3 {
      let i = Double(index)
      let p = random() * tau
      let q = random() * tau
      warps.append((p, q, 1.25 * i * (0.85 + random() * 0.55), 0.6 / i))
    }
    let frequency = 0.55 + random() * 0.42
    let phase = random()
    let angle = random() * tau
    let c = cos(angle), n = sin(angle)
    return { x0, y0 in
      var x = (x0 * c - y0 * n) * 0.85
      var y = (x0 * n + y0 * c) * 0.85
      for (p, q, k, m) in warps {
        x += m * sin(k * y + p)
        y += m * sin(k * x + q)
      }
      var t = x * frequency + phase
      t -= floor(t)
      return pow(1 - t, 2.1) * smooth(0, 0.06, t) * (1 - 0.3 * min(1, abs(y)))
    }
  }

  func toneField() -> Field {
    var field: Field = { _, _ in 0 }
    var exposure = 1.0
    for attempt in 0..<8 {
      field = Self.field(seed: hashValue32 &+ (UInt32(attempt) &* 0x9e3779b9))
      var sum = 0.0, squares = 0.0, count = 0.0
      for j in 0..<16 {
        for i in 0..<16 {
          let x = (Double(i) + 0.5) / 8 - 1
          let y = (Double(j) + 0.5) / 8 - 1
          guard x * x + y * y <= 1 else { continue }
          let v = field(x, y)
          sum += v
          squares += v * v
          count += 1
        }
      }
      let mean = sum / count
      exposure = 0.24 / mean
      if sqrt(squares / count - mean * mean) * exposure > 0.19 && exposure < 1.9 { break }
    }
    let white = 1 - exp(-1.35 * 1.25)
    return { x, y in
      let value = 1 - exp(-field(x, y) * exposure * 1.35)
      return min(1, max(0, 0.03 + 0.97 * value / white))
    }
  }

  enum Hue: String, CaseIterable {
    case blue, purple, pink

    // --color-accent-* converted to OKLCH (hue in radians).
    private var token: (lightness: Double, chroma: Double, angle: Double) {
      switch self {
      case .blue: return (0.71951494, 0.16261239, -2.09008665)   // #11afff
      case .purple: return (0.59945723, 0.22542180, -1.13698741) // #8e56f5
      case .pink: return (0.66003653, 0.25861396, -0.25953170)   // #f52bb5
      }
    }

    private func linearRGB(_ tone: Double) -> (Double, Double, Double) {
      let (lightness, chroma, angle) = token
      let k = tone <= 0.74 ? tone / 0.74 : (tone - 0.74) / 0.26
      let light = tone <= 0.74 ? 0.24 + (lightness - 0.24) * k : lightness + (0.86 - lightness) * k
      let c = tone <= 0.74 ? 0.06 + (chroma - 0.06) * pow(k, 0.8) : chroma + (0.10 - chroma) * k
      let a = c * cos(angle), b = c * sin(angle)
      func cube(_ x: Double) -> Double { x * x * x }
      func clip(_ x: Double) -> Double { min(1, max(0, x)) }
      let l = cube(light + 0.3963377774 * a + 0.2158037573 * b)
      let m = cube(light - 0.1055613458 * a - 0.0638541728 * b)
      let s = cube(light - 0.0894841775 * a - 1.2914855480 * b)
      return (
        clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        clip(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
      )
    }

    var cap: Double {
      var low = 0.0, high = 1.0
      for _ in 0..<20 {
        let mid = (low + high) / 2
        let (r, g, b) = linearRGB(mid)
        let luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
        if 1.05 / (luminance + 0.05) >= 4.6 { low = mid } else { high = mid }
      }
      return low
    }

    func color(_ tone: Double) -> SIMD4<UInt8> {
      func channel(_ x: Double) -> UInt8 {
        let value = x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1 / 2.4) - 0.055
        return UInt8((value * 255).rounded())
      }
      let (r, g, b) = linearRGB(tone)
      return SIMD4(channel(r), channel(g), channel(b), 255)
    }
  }

  private static let palettes = Hue.allCases.map { hue in
    (0..<256).map { hue.color(Double($0) / 255) }
  }

  // All three dashboard placements use the same 28 pt disc.
  static let size = 64

  func pixels() -> [SIMD4<UInt8>] {
    let palette = Self.palettes[Int(hashValue32 % 3)]
    let field = toneField()
    let cap = hue.cap
    let radius = Double(Self.size) / 2
    var pixels = [SIMD4<UInt8>]()
    pixels.reserveCapacity(Self.size * Self.size)
    for j in 0..<Self.size {
      for i in 0..<Self.size {
        let x = (Double(i) + 0.5) / radius - 1
        let y = (Double(j) + 0.5) / radius - 1
        var tone = field(x, y)
        if underInitials {
          let w = 1 - Self.smooth(0.62, 0.98, hypot(x, y))
          tone = tone * (1 - w) + w * cap * (1 - exp(-tone / cap))
        }
        pixels.append(palette[Int((tone * 255).rounded())])
      }
    }
    return pixels
  }
}

#if canImport(UIKit)
@MainActor
extension LightAvatarRenderer {
  private static var pending: [Self: Task<UIImage?, Never>] = [:]
  private static let cache: NSCache<NSString, UIImage> = {
    let cache = NSCache<NSString, UIImage>()
    cache.countLimit = 32
    return cache
  }()

  private var key: NSString { "\(hashValue32):\(underInitials)" as NSString }

  var darkColor: UIColor {
    let rgb = hue.color(0)
    return UIColor(red: CGFloat(rgb.x) / 255, green: CGFloat(rgb.y) / 255,
                   blue: CGFloat(rgb.z) / 255, alpha: 1)
  }

  func cachedImage() -> UIImage? { Self.cache.object(forKey: key) }

  func imageAsync() async -> UIImage? {
    if let image = cachedImage() { return image }
    if let task = Self.pending[self] { return await task.value }
    let task = Task.detached(priority: .userInitiated) { () -> UIImage? in
      let data = pixels().withUnsafeBytes { Data($0) }
      guard let provider = CGDataProvider(data: data as CFData),
        let space = CGColorSpace(name: CGColorSpace.sRGB),
        let bitmap = CGImage(
          width: Self.size, height: Self.size, bitsPerComponent: 8, bitsPerPixel: 32,
          bytesPerRow: Self.size * 4, space: space,
          bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
          provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent
        )
      else { return nil }
      return UIImage(cgImage: bitmap)
    }
    Self.pending[self] = task
    defer { Self.pending[self] = nil }
    let image = await task.value
    if let image { Self.cache.setObject(image, forKey: key) }
    return image
  }
}
#endif
