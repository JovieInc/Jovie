import Foundation
import Testing
@testable import Jovie

struct MobileBrowserAuthURLBuilderTests {
  @Test func mobileAuthKeepsTheExistingIOSCallbackAndStorageScope() {
    #expect(NativeAuthPlatform.client == "ios")
    #expect(NativeAuthPlatform.pendingVerifierKey == "ie.jov.Jovie.auth.pendingCodeVerifier")
    #expect(MobileAuthReturnParser.isCodeCallback(
      URL(string: "ie.jov.jovie://auth/complete?code=abc&state=xyz")!
    ))
    #expect(MobileAuthReturnParser.isCodeCallback(
      URL(string: "https://jov.ie/auth/ios/complete?code=abc&state=xyz")!
    ))
    #expect(!MobileAuthReturnParser.isCodeCallback(
      URL(string: "https://jov.ie/auth/macos/complete?code=abc&state=xyz")!
    ))
  }
}
