import SwiftUI
import Testing
@testable import JovieKit

struct PhotoLoginTests {
  @Test func restingDrawerMatchesTheDrawing() {
    func top(height: CGFloat = 844, content: CGFloat = 262, methods: Int = 3) -> CGFloat {
      LoginLayout.drawerTop(
        screenHeight: height, topInset: 47, bottomInset: 34, contentHeight: content, methodCount: methods
      )
    }
    #expect(top() == 540)
    #expect(top() + LoginLayout.titleInset == 568)
    #expect(top(height: 874) == 570)
    #expect(top(content: 174, methods: 1) == 628)
    #expect(top(content: 400) == 402)
    #expect(top(content: 2_000) == 47 + LoginLayout.minimumPhoto)
  }

  @Test func emailStepSitsAboveTheKeyboardAndBelowBack() {
    func title(height: CGFloat = 844, top: CGFloat = 47, keyboard: CGFloat, form: CGFloat = 144) -> CGFloat {
      LoginLayout.emailTitleTop(
        screenHeight: height, topInset: top, keyboardHeight: keyboard, formHeight: form
      )
    }
    #expect(title(keyboard: 0) == 282)
    #expect(title(keyboard: 302) == 282)
    #expect(title(keyboard: 336) == 248)
    #expect(title(height: 667, top: 20, keyboard: 260) == 105)
    #expect(title(keyboard: 336, form: 600) == 102)
  }

  @Test func statusSharesOneLineAndBlocksInputWhileBusy() {
    #expect(LoginStatus.ready.message == nil)
    #expect(LoginStatus.failed("Try again.").message == "Try again.")
    #expect(LoginStatus.ready.acceptsInput && LoginStatus.failed("x").acceptsInput)
    #expect(!LoginStatus.opening("x").acceptsInput && !LoginStatus.unavailable("x").acceptsInput)
  }

  @Test(arguments: ["mara@example.com", " mara+tour@mail.example.co ", "M@EXAMPLE.com"])
  func plausibleAddressesAreTrimmed(input: String) {
    #expect(LoginEmail.normalized(input) == input.trimmingCharacters(in: .whitespaces))
  }

  @Test(arguments: ["", "mara", "@example.com", "mara@", "mara@example", "a b@example.com", "a@b@c.com", "a@.com", "a@b..com", "a@ex_ample.com"])
  func implausibleAddressesAreRejected(input: String) {
    #expect(LoginEmail.normalized(input) == nil)
  }

  @Test func googleMarkArtworkParses() {
    for part in GoogleMark.parts {
      #expect(Path(part.path)?.isEmpty == false)
    }
  }

  @Test func twoBrandsShareOneScreen() throws {
    let url = try #require(URL(string: "https://example.com"))
    let brand = LoginBrand(name: "LogYourBody", photo: nil, methods: [.apple],
      termsURL: url, privacyURL: url, supportURL: url)
    #expect(brand.title == "Log in to LogYourBody")
  }
}
