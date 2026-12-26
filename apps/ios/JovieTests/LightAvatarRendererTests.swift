import Foundation
import Testing
@testable import Jovie

struct LightAvatarRendererTests {
  @Test func matchesSharedVectors() {
    // JOV-17708, in the order supplied by the design recipe.
    let points: [(Double, Double)] = [(0, 0), (-0.5, -0.5), (0.5, -0.5), (-0.5, 0.5), (0.5, 0.5), (0.2, -0.8)]
    let vectors: [(String, UInt32, String, [Double])] = [
      ("00000000-0000-4000-8000-000000000001", 3566441839, "purple",
       [0.621621, 0.311582, 0.211671, 0.674302, 0.445522, 0.687434]),
      ("00000000-0000-4000-8000-000000000002", 4263862273, "purple",
       [0.03846, 0.130616, 0.493219, 0.247184, 0.298893, 0.181962]),
      ("00000000-0000-4000-8000-000000000003", 86676305, "pink",
       [0.397059, 0.498897, 0.032782, 0.258146, 0.58902, 0.044801]),
      ("7f3c2a10-5b1e-4c88-9d2a-0a1b2c3d4e5f", 2980640153, "pink",
       [0.694738, 0.63076, 0.337432, 0.182052, 0.667924, 0.042691]),
      ("c0ffee00-1234-4abc-8def-112233445566", 3965565044, "pink",
       [0.136063, 0.498457, 0.631734, 0.041005, 0.03135, 0.060412]),
      ("person_é_測試", 490424434, "purple",
       [0.112125, 0.035497, 0.591789, 0.462429, 0.68388, 0.415534]),
    ]
    for (id, hash, hue, tones) in vectors {
      let renderer = LightAvatarRenderer(id: id, underInitials: false)
      #expect(renderer.hashValue32 == hash)
      #expect(renderer.hue.rawValue == hue)
      let tone = renderer.toneField()
      for ((x, y), expected) in zip(points, tones) {
        #expect(abs(tone(x, y) - expected) < 1e-5)
      }
    }
  }

  @Test func initialsRequireAName() {
    for name in [nil, "", " Visitor ", "Subscriber", "Promo Subscriber", "SMS Subscriber",
                 "Email Subscriber", "Spotify Listener", "Customer", "@handle", "?"] {
      #expect(LightAvatarRenderer.initials(for: name) == nil)
    }
    #expect(LightAvatarRenderer.initials(for: "Mira Vale") == "MV")
  }

  @Test func accentStopsAndContrast() {
    let tokens: [SIMD4<UInt8>] = [
      SIMD4(17, 175, 255, 255), SIMD4(142, 86, 245, 255), SIMD4(245, 43, 181, 255),
    ]
    for (hue, token) in zip(LightAvatarRenderer.Hue.allCases, tokens) {
      #expect(hue.color(0.74) == token)
      let color = hue.color(hue.cap)
      func linear(_ byte: UInt8) -> Double {
        let x = Double(byte) / 255
        return x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4)
      }
      let y = 0.2126 * linear(color.x) + 0.7152 * linear(color.y) + 0.0722 * linear(color.z)
      #expect(abs(1.05 / (0.05 + y) - 4.6) < 0.05)
    }
  }

  @Test func onlyTheCenterIsDarkenedForInitials() {
    let id = "00000000-0000-4000-8000-000000000001"
    let plain = LightAvatarRenderer(id: id, underInitials: false).pixels()
    let capped = LightAvatarRenderer(id: id, underInitials: true).pixels()
    #expect(plain.count == 64 * 64)
    #expect(plain[32] == capped[32])
    #expect(plain[32 * 64 + 32] != capped[32 * 64 + 32])
  }

  @Test func optionalProfileIDSurvivesCacheRoundTrip() throws {
    let encoder = JSONEncoder()
    let decoder = JSONDecoder()
    let old = try encoder.encode(MobileMeResponse.previewStorefront)
    #expect(try decoder.decode(MobileMeResponse.self, from: old).profileID == nil)
    var payload = try #require(JSONSerialization.jsonObject(with: old) as? [String: Any])
    payload["profileId"] = "fixture-profile"
    let data = try JSONSerialization.data(withJSONObject: payload)
    let profile = try decoder.decode(MobileMeResponse.self, from: data)
    #expect(profile.profileID == "fixture-profile")
    #expect(try decoder.decode(MobileMeResponse.self, from: encoder.encode(profile)) == profile)
  }
}

#if canImport(UIKit)
import SwiftUI
import XCTest

final class DashboardAvatarLayoutTests: XCTestCase {
  @MainActor
  func testDashboardFallbacksKeepPhotoFootprint() async throws {
    let id = "00000000-0000-4000-8000-000000000003"
    func fixture(_ name: String, profileID: String?) -> DashboardAvatarView {
      let response = MobileMeResponse(
        state: .ready, displayName: name, username: nil, publicProfileURL: nil,
        qrPayload: nil, profileID: profileID, avatarURL: nil,
        appleWalletProfilePassAvailable: false, chatEnabled: true,
        continueOnWebURL: "https://example.com"
      )
      return DashboardAvatarView(profile: AppShellProfile(response: response))
    }

    func checkSize(_ view: DashboardAvatarView) throws {
      let image = try XCTUnwrap(ImageRenderer(content: view).uiImage)
      XCTAssertEqual(image.size, CGSize(width: 28, height: 28))
    }

    let gray = fixture("Mira Vale", profileID: nil)
    try checkSize(gray)
    try checkSize(fixture("Mira Vale", profileID: id))
    for underInitials in [true, false] {
      let renderer = LightAvatarRenderer(id: id, underInitials: underInitials)
      let image = await renderer.imageAsync()
      XCTAssertNotNil(image)
      XCTAssertTrue(image === renderer.cachedImage())
    }
    let named = fixture("Mira Vale", profileID: id)
    let unnamed = fixture("Visitor", profileID: id)
    try checkSize(named)
    try checkSize(unnamed)
    let preview = ImageRenderer(content: HStack(spacing: 16) {
      named
      unnamed
      gray
    }.padding().background(JovieColor.backgroundBase).environment(\.colorScheme, .dark))
    preview.scale = 3
    let attachment = XCTAttachment(image: try XCTUnwrap(preview.uiImage))
    attachment.name = "Dashboard avatars — named, pattern only, missing ID"
    attachment.lifetime = .keepAlways
    add(attachment)
  }
}
#endif
