import Foundation
import JovieKit
import Testing
@testable import Jovie

struct JovieLoginTests {
  @Test func mobileBrowserAuthURLCarriesTheChosenProviderAndKeepsEmailInTheFragment() throws {
    func url(_ request: LoginRequest?) throws -> String {
      try #require(MobileBrowserAuthURLBuilder.signInURL(
        baseURL: URL(string: "https://jov.ie")!,
        codeChallenge: "challenge_123",
        loginRequest: request
      )).absoluteString
    }
    let plain = try url(nil)

    #expect(try url(.google) == plain + "&provider=google")
    #expect(try url(.apple) == plain + "&provider=apple")
    #expect(try url(.email("a+b&c@example.com")) == plain + "#email=a%2Bb%26c%40example.com")

    let logged = ObservabilityRedactor.sanitizedContext(["auth_url": try #require(URL(string: url(.email("mara@example.com"))))])
    #expect(!String(describing: logged).contains("mara"))
  }

  @Test func jovieLoginUsesOneShortStatusAtATime() {
    #expect(JovieLogin.status(isSignInUnavailable: false, isOpening: false, errorMessage: nil) == .ready)
    #expect(JovieLogin.status(isSignInUnavailable: false, isOpening: true, errorMessage: "x") == .opening("Opening Browser..."))
    #expect(JovieLogin.status(isSignInUnavailable: false, isOpening: false, errorMessage: "x") == .failed("x"))
    guard case .unavailable = JovieLogin.status(isSignInUnavailable: true, isOpening: true, errorMessage: "x") else {
      Issue.record("Unavailable must win over the other states")
      return
    }
  }
}
