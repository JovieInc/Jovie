import Foundation
import JovieKit

enum MobileBrowserAuthURLBuilder {
  static func signInURL(
    baseURL: URL,
    returnRoute: String = "/app",
    codeChallenge: String,
    nativeAttempt: String? = nil,
    loginRequest: LoginRequest? = nil,
    processInfo: ProcessInfo = .processInfo
  ) -> URL? {
    let safeReturnRoute = sanitizeReturnRoute(returnRoute) ?? "/app"
    #if os(iOS)
    let isRealBrowserAuthTest =
      processInfo.arguments.contains("-ui-testing-real-browser-auth") ||
      processInfo.environment["JOVIE_IOS_REAL_BROWSER_AUTH"] == "1"
    let authPath = isRealBrowserAuthTest
      ? (processInfo.environment["JOVIE_IOS_REAL_BROWSER_AUTH_PATH"]?
          .trimmingCharacters(in: .whitespacesAndNewlines)
          .nilIfEmpty ?? "api/dev/test-auth/mobile-provider-complete")
      : "auth/start"

    if isRealBrowserAuthTest, baseURL.scheme?.lowercased() != "https" {
      MobileAuthDiagnostics.record(
        "auth_url_rejected",
        detail: "real browser auth requires HTTPS"
      )
      return nil
    }
    #else
    let authPath = "auth/start"
    #endif

    guard isSupportedBrowserAuthURL(baseURL) else {
      MobileAuthDiagnostics.record(
        "auth_url_rejected",
        detail: "browser auth requires https or localhost http"
      )
      return nil
    }

    guard var components = URLComponents(
      url: baseURL.appending(path: authPath),
      resolvingAgainstBaseURL: false
    ) else {
      return nil
    }

    components.queryItems = [
      URLQueryItem(name: "client", value: NativeAuthPlatform.client),
      URLQueryItem(name: "intent", value: "sign_in"),
      URLQueryItem(name: "return_to", value: safeReturnRoute),
      URLQueryItem(name: "code_challenge", value: codeChallenge),
      URLQueryItem(name: "code_challenge_method", value: "S256"),
    ]

    if let nativeAttempt {
      guard MobileAuthReturnParser.isValidNativeAttempt(nativeAttempt) else { return nil }
      components.queryItems?.append(URLQueryItem(name: "native_attempt", value: nativeAttempt))
    }

    #if os(iOS)
    if isRealBrowserAuthTest {
      components.queryItems?.append(
        URLQueryItem(
          name: "persona",
          value: processInfo.environment["JOVIE_IOS_REAL_BROWSER_AUTH_PERSONA"] ?? "creator-ready"
        )
      )

      if let testToken = processInfo.environment["JOVIE_IOS_REAL_BROWSER_AUTH_TOKEN"]?
        .trimmingCharacters(in: .whitespacesAndNewlines),
         !testToken.isEmpty
      {
        components.queryItems?.append(URLQueryItem(name: "test_token", value: testToken))
      }
    }

    #endif

    // The provider is a fixed value the server checks. The email address stays in
    // the fragment, which browsers never send, so it can't reach a server log.
    switch loginRequest {
    case .google:
      components.queryItems?.append(URLQueryItem(name: "provider", value: "google"))
    case .apple:
      components.queryItems?.append(URLQueryItem(name: "provider", value: "apple"))
    case let .email(address):
      guard let encoded = address.addingPercentEncoding(withAllowedCharacters: unreserved) else {
        return nil
      }
      components.percentEncodedFragment = "email=\(encoded)"
    case nil:
      break
    }

    guard let url = components.url, isSupportedBrowserAuthURL(url) else {
      return nil
    }

    return url
  }

  private static let unreserved = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
  )

  static func isSupportedBrowserAuthURL(_ url: URL) -> Bool {
    guard let scheme = url.scheme?.lowercased(),
          let host = url.host?.lowercased(),
          !host.isEmpty
    else {
      return false
    }

    if scheme == "https" {
      return true
    }

    if scheme == "http" {
      return host == "localhost"
        || host == "127.0.0.1"
        || host == "::1"
        || host.hasSuffix(".localhost")
    }

    return false
  }

  private static func sanitizeReturnRoute(_ route: String) -> String? {
    let trimmed = route.trimmingCharacters(in: .whitespacesAndNewlines)
    guard trimmed.starts(with: "/"),
          !trimmed.starts(with: "//"),
          !trimmed.contains("://"),
          !trimmed.contains("\\")
    else {
      return nil
    }

    guard let components = URLComponents(string: trimmed),
          components.scheme == nil,
          components.host == nil
    else {
      return nil
    }

    return trimmed
  }
}
private extension String {
  var nilIfEmpty: String? {
    isEmpty ? nil : self
  }
}
