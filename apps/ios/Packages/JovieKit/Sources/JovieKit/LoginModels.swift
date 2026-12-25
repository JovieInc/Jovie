import Foundation
import SwiftUI

public enum LoginMethod: String, CaseIterable, Sendable {
  case google
  case apple
  case email
}

/// What the person asked for on the login screen. The app decides how to start it.
public enum LoginRequest: Equatable, Sendable {
  case google
  case apple
  /// A trimmed address that passed `LoginEmail.normalized`.
  case email(String)
}

/// Every message shares one reserved line, so keep each short enough for it.
public enum LoginStatus: Equatable, Sendable {
  case ready
  case opening(String)
  case failed(String)
  case unavailable(String)

  var message: String? {
    switch self {
    case .ready: nil
    case let .opening(message), let .failed(message), let .unavailable(message): message
    }
  }

  var acceptsInput: Bool {
    switch self {
    case .ready, .failed: true
    case .opening, .unavailable: false
    }
  }

  var isUnavailable: Bool {
    if case .unavailable = self { true } else { false }
  }
}

/// Everything that differs between two apps that share this login.
public struct LoginBrand {
  let name: String
  let photo: Image?
  let methods: [LoginMethod]
  let termsURL: URL
  let privacyURL: URL
  let supportURL: URL
  let fontName: String?

  /// `photo` is the one replaceable picture. Without it the slot stays plain.
  /// `fontName` is a font the app registers; without it the system font is used.
  public init(
    name: String,
    photo: Image?,
    methods: [LoginMethod],
    termsURL: URL,
    privacyURL: URL,
    supportURL: URL,
    fontName: String? = nil
  ) {
    self.name = name
    self.photo = photo
    self.methods = methods
    self.termsURL = termsURL
    self.privacyURL = privacyURL
    self.supportURL = supportURL
    self.fontName = fontName
  }

  var title: String { "Log in to \(name)" }
}

public enum LoginEmail {
  /// The same light shape check as the web sign-in page. The server still decides.
  public static func normalized(_ input: String) -> String? {
    let address = input.trimmingCharacters(in: .whitespacesAndNewlines)
    let parts = address.split(separator: "@", omittingEmptySubsequences: false)
    guard address.count <= 254, parts.count == 2,
          !parts[0].isEmpty, parts[0].count <= 64,
          !address.contains(where: \.isWhitespace)
    else { return nil }
    let labels = parts[1].split(separator: ".", omittingEmptySubsequences: false)
    let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789-")
    guard labels.count >= 2, labels.allSatisfy({ label in
      !label.isEmpty && label.lowercased().unicodeScalars.allSatisfy(allowed.contains)
    }) else { return nil }
    return address
  }
}

/// Measurements from the approved 390 x 844 drawing (JOV-17949, Dec 24).
enum LoginLayout {
  static let drawerHeight: CGFloat = 304
  static let drawerRadius: CGFloat = 28
  static let titleInset: CGFloat = 28
  static let titleHeight: CGFloat = 31
  static let statusHeight: CGFloat = 21
  static let statusWidth: CGFloat = 340
  static let rowWidth: CGFloat = 300
  static let rowHeight: CGFloat = 32
  static let rowTarget: CGFloat = 44
  static let rowsInset: CGFloat = 2
  static let troubleGap: CGFloat = 8
  static let troubleInset: CGFloat = 16
  static let legalOverlap: CGFloat = 4
  static let fieldWidth: CGFloat = 304
  static let fieldHeight: CGFloat = 48
  static let sendInset: CGFloat = 6
  static let formHeight: CGFloat = 144
  static let formToKeyboard: CGFloat = 116
  static let keyboardHeight: CGFloat = 302
  static let backTop: CGFloat = 3
  static let backLeading: CGFloat = 10
  static let minimumPhoto: CGFloat = 96
  static let bottomInset: CGFloat = 8
  static let photoOpacity: Double = 0.62
  static let photoBlur: CGFloat = 1.5

  static var rowOverhang: CGFloat { (rowTarget - rowHeight) / 2 }

  /// The drawer keeps the drawing's height on every phone and grows only for
  /// larger text. Each missing method lowers it by one row.
  static func drawerTop(
    screenHeight: CGFloat, topInset: CGFloat, bottomInset: CGFloat,
    contentHeight: CGFloat, methodCount: Int
  ) -> CGFloat {
    let missingRows = max(0, LoginMethod.allCases.count - methodCount)
    let drawn = drawerHeight - rowTarget * CGFloat(missingRows)
    let needed = contentHeight + bottomInset + Self.bottomInset
    return max(topInset + minimumPhoto, screenHeight - max(drawn, needed))
  }

  /// Where the title sits once the form has risen above the keyboard.
  static func emailTitleTop(
    screenHeight: CGFloat, topInset: CGFloat, keyboardHeight: CGFloat, formHeight: CGFloat
  ) -> CGFloat {
    let keyboardTop = screenHeight - max(keyboardHeight, Self.keyboardHeight)
    let belowBack = topInset + backTop + rowTarget + troubleGap
    return max(belowBack, keyboardTop - formToKeyboard - formHeight)
  }
}

enum LoginMotion {
  static let duration = 0.32
  static let move = Animation.timingCurve(0.32, 0.72, 0, 1, duration: duration)

  /// The outgoing controls are gone before the incoming ones start to show.
  static func fade(isShowing: Bool) -> Animation {
    isShowing
      ? .easeOut(duration: duration / 2).delay(duration / 2)
      : .easeOut(duration: duration / 2)
  }
}
