import SwiftUI

/// Google's four-colour "G", from the published 24-unit artwork. Drawn in code
/// because the shared package carries source files only.
struct GoogleMark: View {
  let size: CGFloat

  var body: some View {
    ZStack {
      ForEach(Self.parts, id: \.hex) { part in
        Path(part.path)?.fill(Color(loginHex: part.hex))
      }
    }
    .frame(width: 24, height: 24)
    .scaleEffect(size / 24)
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }

  struct Part {
    let hex: UInt32
    let path: String
  }

  static let parts = [
    Part(hex: 0x4285F4, path: """
      22.56 12.25 m 22.56 11.47 22.49 10.72 22.36 10 c 12 10 l 12 14.26 l 17.92 14.26 l
      17.66 15.63 16.88 16.79 15.71 17.57 c 15.71 20.34 l 19.28 20.34 l
      21.36 18.42 22.56 15.6 22.56 12.25 c h
      """),
    Part(hex: 0x34A853, path: """
      12 23 m 14.97 23 17.46 22.02 19.28 20.34 c 15.71 17.57 l
      14.73 18.23 13.48 18.63 12 18.63 c 9.14 18.63 6.71 16.7 5.84 14.1 c 2.18 14.1 l
      2.18 16.94 l 3.99 20.53 7.7 23 12 23 c h
      """),
    Part(hex: 0xFBBC05, path: """
      5.84 14.09 m 5.62 13.43 5.49 12.73 5.49 12 c 5.49 11.27 5.62 10.57 5.84 9.91 c
      5.84 7.07 l 2.18 7.07 l 1.43 8.55 1 10.22 1 12 c 1 13.78 1.43 15.45 2.18 16.93 c
      5.03 14.71 l 5.84 14.09 l h
      """),
    Part(hex: 0xEA4335, path: """
      12 5.38 m 13.62 5.38 15.06 5.94 16.21 7.02 c 19.36 3.87 l 17.45 2.09 14.97 1 12 1 c
      7.7 1 3.99 3.47 2.18 7.07 c 5.84 9.91 l 6.71 7.31 9.14 5.38 12 5.38 c h
      """),
  ]
}

extension Color {
  init(loginHex hex: UInt32) {
    self.init(
      .sRGB,
      red: Double((hex >> 16) & 0xFF) / 255,
      green: Double((hex >> 8) & 0xFF) / 255,
      blue: Double(hex & 0xFF) / 255
    )
  }
}
