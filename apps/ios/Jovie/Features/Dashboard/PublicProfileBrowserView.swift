import AVFoundation
import SwiftUI
import UIKit
import WebKit

struct PublicProfileBrowserDestination: Identifiable, Equatable {
  let url: URL
  let policy: PublicProfileURLPolicy
  var id: URL { url }
}

struct PublicProfileURLPolicy: Equatable {
  let allowedHost: String
  let allowedProfileRoot: String

  /// Canonical public-profile reserved roots from desktop `navigation.ts`
  /// plus iOS `mobile-auth-return`. First-path-segment match only.
  private static let reservedRootSegments: Set<String> = [
    ".well-known",
    "_next",
    "__clerk",
    "a",
    "about",
    "account",
    "actions",
    "admin",
    "ai",
    "alternatives",
    "api",
    "app",
    "artist-notifications",
    "artist-profile",
    "artist-profiles",
    "artist-selection",
    "artists",
    "auth",
    "auth-return",
    "billing",
    "blog",
    "brand",
    "changelog",
    "claim",
    "clerk",
    "compare",
    "demo",
    "demovideo",
    "desktop-auth",
    "docs",
    "download",
    "drop",
    "favicon.ico",
    "go",
    "hud",
    "hud-tv",
    "investor-portal",
    "investors",
    "launch",
    "legal",
    "llms-full.txt",
    "llms.txt",
    "mobile-auth-return",
    "new",
    "og",
    "onboarding",
    "out",
    "p",
    "pay",
    "pricing",
    "r",
    "renders",
    "s",
    "share",
    "sign-in",
    "sign-up",
    "signin",
    "signup",
    "sso-callback",
    "support",
    "unavailable",
    "waitlist",
  ]

  private static let allowedHosts: Set<String> = [
    "jov.ie",
    "staging.jov.ie",
  ]

  private static let usernamePattern = /^[A-Za-z][A-Za-z0-9._-]{1,28}[A-Za-z0-9]$/
  private static let childSegmentPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/

  init?(webBaseURL: URL) {
    guard webBaseURL.scheme?.lowercased() == "https",
          let host = webBaseURL.host?.lowercased(),
          Self.allowedHosts.contains(host),
          let profileRoot = Self.validatedProfileRoot(for: webBaseURL)
    else {
      return nil
    }

    allowedHost = host
    allowedProfileRoot = profileRoot
  }

  init?(publicProfileURL: String) {
    guard let url = URL(string: publicProfileURL) else { return nil }
    self.init(webBaseURL: url)
  }

  func validatedURL(from value: String?) -> URL? {
    guard let value,
          let url = URL(string: value),
          allows(url)
    else {
      return nil
    }

    return url
  }

  func allows(_ url: URL) -> Bool {
    url.scheme?.lowercased() == "https"
      && url.host?.lowercased() == allowedHost
      && Self.validatedProfileRoot(for: url) == allowedProfileRoot
  }

  private static func validatedProfileRoot(for url: URL) -> String? {
    guard let decodedPath = url.path.removingPercentEncoding,
          !decodedPath.contains("\\"),
          !decodedPath.contains("//")
    else {
      return nil
    }

    let segments = decodedPath.split(separator: "/", omittingEmptySubsequences: true)
      .map(String.init)
    guard let root = segments.first,
          segments.count <= 4,
          root.wholeMatch(of: usernamePattern) != nil,
          !reservedRootSegments.contains(root.lowercased()),
          segments.dropFirst().allSatisfy({
            $0.wholeMatch(of: childSegmentPattern) != nil
          })
    else {
      return nil
    }

    return root.lowercased()
  }
}

/// Media contract for the in-app public profile / smart-link browser.
///
/// The hosted web app owns the single playback engine (JOV-3683 / JOV-5871);
/// on iOS that engine runs inside this WKWebView. Without these flags iOS
/// forces media into the fullscreen system player and rejects programmatic
/// resume (lock-screen / Media Session `play`), which reads as a dead player.
enum PublicProfileBrowserMediaPolicy {
  static func configure(_ configuration: WKWebViewConfiguration) {
    // CompactArtistIdentity reserves 44pt for our arrow instead of docking
    // a second photo. This main-frame layout hint never changes shared URLs.
    configuration.userContentController.addUserScript(
      WKUserScript(
        source: "window.jovieProfileBack = true;",
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true
      )
    )
    configuration.allowsInlineMediaPlayback = true
    configuration.mediaTypesRequiringUserActionForPlayback = []
  }
}

/// Haptic styles the hosted web app may request through the `jovieHaptics`
/// script message handler. The web side (`apps/web/lib/haptics`) posts
/// `{ style: "<raw value>" }`; anything else is ignored.
enum WebHapticStyle: String, CaseIterable {
  case selection
  case light
  case medium
  case heavy
  case success
  case error

  /// Parses a WKScriptMessage body; unknown or malformed bodies return nil.
  init?(messageBody: Any) {
    guard
      let body = messageBody as? [String: Any],
      let raw = body["style"] as? String,
      let style = WebHapticStyle(rawValue: raw)
    else {
      return nil
    }
    self = style
  }
}

/// Plays web-requested haptics on the native engine so the release-page
/// service dial ticks per item like a UIPickerView. Main-frame only.
@MainActor
final class WebHapticsMessageHandler: NSObject, WKScriptMessageHandler {
  static let name = "jovieHaptics"

  private let selection = UISelectionFeedbackGenerator()
  private let light = UIImpactFeedbackGenerator(style: .light)
  private let medium = UIImpactFeedbackGenerator(style: .medium)
  private let heavy = UIImpactFeedbackGenerator(style: .heavy)
  private let notification = UINotificationFeedbackGenerator()

  func userContentController(
    _ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage
  ) {
    guard message.frameInfo.isMainFrame, let style = WebHapticStyle(messageBody: message.body) else {
      return
    }
    play(style)
  }

  func play(_ style: WebHapticStyle) {
    switch style {
    case .selection:
      selection.selectionChanged()
      selection.prepare()
    case .light:
      light.impactOccurred()
    case .medium:
      medium.impactOccurred()
    case .heavy:
      heavy.impactOccurred()
    case .success:
      notification.notificationOccurred(.success)
    case .error:
      notification.notificationOccurred(.error)
    }
  }

  static func install(on configuration: WKWebViewConfiguration) -> WebHapticsMessageHandler {
    let handler = WebHapticsMessageHandler()
    configuration.userContentController.add(handler, name: name)
    handler.selection.prepare()
    return handler
  }
}

/// Audio-session contract for web playback surfaces. `.playback` keeps audio
/// audible with the ringer switch off and lets it continue when the app
/// backgrounds (paired with the `audio` background mode). Deactivation with
/// `.notifyOthersOnDeactivation` hands focus back (e.g. resumes Music) when the
/// browser is dismissed.
enum WebPlaybackAudioSessionPolicy {
  static let category: AVAudioSession.Category = .playback
  static let mode: AVAudioSession.Mode = .default
  static let deactivationOptions: AVAudioSession.SetActiveOptions = [
    .notifyOthersOnDeactivation,
  ]

  @MainActor
  static func activate() {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(category, mode: mode)
      try session.setActive(true)
    } catch {
      // Non-fatal: playback still works under the default session, just
      // without silent-switch / background guarantees.
    }
  }

  @MainActor
  static func deactivate() {
    do {
      try AVAudioSession.sharedInstance().setActive(false, options: deactivationOptions)
    } catch {
      // Another session may already own the route; nothing to recover.
    }
  }
}

@MainActor
final class PublicProfileBrowserModel: NSObject, ObservableObject, WKNavigationDelegate {
  @Published private(set) var isLoading = true
  @Published private(set) var canGoBack = false
  @Published private(set) var errorMessage: String?

  let webView: WKWebView

  private let hapticsHandler: WebHapticsMessageHandler
  private let initialURL: URL
  private let policy: PublicProfileURLPolicy
  private var didPresentUITestFailure = false

  init(initialURL: URL, policy: PublicProfileURLPolicy) {
    self.initialURL = initialURL
    self.policy = policy

    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    PublicProfileBrowserMediaPolicy.configure(configuration)
    hapticsHandler = WebHapticsMessageHandler.install(on: configuration)
    webView = WKWebView(frame: .zero, configuration: configuration)

    super.init()

    webView.navigationDelegate = self
    webView.allowsBackForwardNavigationGestures = true
    webView.isOpaque = false
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    webView.scrollView.alwaysBounceVertical = true
    let refresh = UIRefreshControl()
    refresh.addTarget(self, action: #selector(reload), for: .valueChanged)
    webView.scrollView.refreshControl = refresh
  }

  func load() {
    errorMessage = nil
    isLoading = true

    if ProcessInfo.processInfo.arguments.contains("-ui-testing-public-profile-error"),
       !didPresentUITestFailure
    {
      didPresentUITestFailure = true
      isLoading = false
      errorMessage = "Couldn't load this profile."
      return
    }

    if let html = LaunchFixtures.publicProfileHTML {
      webView.loadHTMLString(html, baseURL: initialURL)
      return
    }

    webView.load(URLRequest(url: initialURL))
  }

  func backOrDismiss(_ dismiss: () -> Void) {
    if webView.canGoBack {
      webView.goBack()
    } else {
      dismiss()
    }
  }

  @objc func reload() {
    errorMessage = nil
    isLoading = true

    if webView.url == nil || LaunchFixtures.publicProfileHTML != nil {
      load()
    } else {
      webView.reload()
    }
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = navigationAction.request.url else {
      decisionHandler(.cancel)
      refuseNavigation(in: webView)
      return
    }

    // WKWebView uses about:blank while applying loadHTMLString / empty documents.
    // That is not an origin escape and must not trip the public-profile error state.
    if url.scheme?.lowercased() == "about" {
      decisionHandler(.allow)
      return
    }

    guard policy.allows(url) else {
      decisionHandler(.cancel)
      refuseNavigation(in: webView)
      return
    }

    decisionHandler(.allow)
  }

  func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation?) {
    errorMessage = nil
    isLoading = true
    updateNavigationState(webView)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation?) {
    isLoading = false
    updateNavigationState(webView)
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation?,
    withError error: Error
  ) {
    showLoadFailure(error, in: webView)
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation?, withError error: Error) {
    showLoadFailure(error, in: webView)
  }

  private func showLoadFailure(_ error: Error, in webView: WKWebView) {
    let nsError = error as NSError
    webView.scrollView.refreshControl?.endRefreshing()
    guard nsError.code != NSURLErrorCancelled else { return }

    isLoading = false
    errorMessage = "Couldn't load this profile."
    updateNavigationState(webView)
  }

  private func refuseNavigation(in webView: WKWebView) {
    isLoading = false
    if webView.url == nil {
      errorMessage = "Couldn't load this profile."
    }
    updateNavigationState(webView)
  }

  private func updateNavigationState(_ webView: WKWebView) {
    canGoBack = webView.canGoBack
    if !isLoading { webView.scrollView.refreshControl?.endRefreshing() }
  }
}

private struct PublicProfileWebView: UIViewRepresentable {
  let webView: WKWebView

  func makeUIView(context: Context) -> WKWebView {
    webView
  }

  func updateUIView(_ uiView: WKWebView, context: Context) {}
}

struct PublicProfileBrowserView: View {
  @Environment(\.dismiss) private var dismiss
  @StateObject private var model: PublicProfileBrowserModel

  init(initialURL: URL, policy: PublicProfileURLPolicy) {
    _model = StateObject(
      wrappedValue: PublicProfileBrowserModel(initialURL: initialURL, policy: policy)
    )
  }

  var body: some View {
    ZStack(alignment: .topLeading) {
      ZStack {
        PublicProfileWebView(webView: model.webView)
          .ignoresSafeArea(.container, edges: .vertical)
          .accessibilityIdentifier("public-profile-web-view")

        // Hermetic UI-test marker (JOV-7763): under -ui-testing-ready the model
        // loads a local HTML string (no network), but WKWebView's rendered body
        // text is not reliably exposed to XCUITest as a staticText on device
        // (the test timed out waiting on it). Expose a deterministic SwiftUI
        // label so the harness asserts a real accessibility element, never the
        // web view's accessibility tree. The marker appears once the ready
        // fixture has finished (not loading, no error).
        if ProcessInfo.processInfo.arguments.contains("-ui-testing-ready"),
           !model.isLoading,
           model.errorMessage == nil
        {
          Text("Public Profile")
            .accessibilityIdentifier("public-profile-content-ready")
            // Keep it off the visual surface: the marker exists for the
            // accessibility tree, not the user-facing browser.
            .frame(width: 0, height: 0)
            .opacity(0)
            .accessibilityHidden(false)
        }

        if model.isLoading {
          ProgressView()
            .tint(JovieColor.textPrimary)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(JovieColor.backgroundBase.opacity(0.82))
            .accessibilityLabel("Loading Public Profile")
        }

        if let errorMessage = model.errorMessage {
          VStack(spacing: JovieSpacing.large) {
            Text(errorMessage)
              .font(JovieFont.body(size: 16, weight: .medium))
              .foregroundStyle(JovieColor.textPrimary)

            Button("Retry") {
              model.reload()
            }
            .buttonStyle(JoviePillButtonStyle(filled: true))
            .frame(maxWidth: 220)
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(JovieColor.backgroundBase)
          .accessibilityIdentifier("public-profile-browser-error")
        }
      }

      Button {
        model.backOrDismiss { dismiss() }
      } label: {
        Image(systemName: "arrow.backward")
          .font(.system(size: 20, weight: .regular))
          .foregroundStyle(JovieColor.textPrimary)
          .frame(width: 44, height: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(model.canGoBack ? "Back" : "Close Public Profile")
      .accessibilityIdentifier(model.canGoBack ? "public-profile-browser-back" : "public-profile-browser-close")
      .padding(.leading, 20)
    }
    .background(JovieColor.backgroundBase.ignoresSafeArea())
    .task {
      WebPlaybackAudioSessionPolicy.activate()
      model.load()
    }
    .onDisappear {
      WebPlaybackAudioSessionPolicy.deactivate()
    }
  }
}
