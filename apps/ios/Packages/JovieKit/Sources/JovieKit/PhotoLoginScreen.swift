import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// The shared login: a photo, a drawer with the sign-in methods, and an email
/// step that rises with the keyboard as one piece.
public struct PhotoLoginScreen: View {
  private let brand: LoginBrand
  private let status: LoginStatus
  private let onContinue: @MainActor (LoginRequest) -> Void

  @State private var isEmailStep = false
  @State private var email = ""
  @State private var emailError: String?
  @State private var keyboardHeight: CGFloat = 0
  @State private var contentHeight: CGFloat = 0
  @State private var formHeight = LoginLayout.formHeight
  @FocusState private var isEmailFocused: Bool
  @ScaledMetric(relativeTo: .title2) private var titleScale: CGFloat = 1
  @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  public init(
    brand: LoginBrand,
    status: LoginStatus,
    onContinue: @escaping @MainActor (LoginRequest) -> Void
  ) {
    self.brand = brand
    self.status = status
    self.onContinue = onContinue
  }

  public var body: some View {
    GeometryReader { safeArea in
      GeometryReader { screen in
        layers(size: screen.size, insets: safeArea.safeAreaInsets)
      }
      .ignoresSafeArea()
    }
    .ignoresSafeArea(.keyboard)
    .background(LoginPalette.drawer.ignoresSafeArea())
    .environment(\.colorScheme, .dark)
    .onChange(of: message) { _, message in
      if let message { AccessibilityNotification.Announcement(message).post() }
    }
    #if canImport(UIKit)
    .onReceive(
      NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)
    ) { notification in
      guard
        let frame = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
        case let height = UIScreen.main.bounds.height - frame.minY, height > 0
      else { return }
      withAnimation(movement) { keyboardHeight = height }
    }
    #endif
  }

  private func layers(size: CGSize, insets: EdgeInsets) -> some View {
    let restTop = LoginLayout.drawerTop(
      screenHeight: size.height, topInset: insets.top, bottomInset: insets.bottom,
      contentHeight: contentHeight, methodCount: brand.methods.count
    )
    let titleTop = isEmailStep
      ? LoginLayout.emailTitleTop(
        screenHeight: size.height, topInset: insets.top,
        keyboardHeight: keyboardHeight, formHeight: formHeight
      )
      : restTop + LoginLayout.titleInset
    let bottom = isEmailStep ? max(keyboardHeight, LoginLayout.keyboardHeight) : insets.bottom
    let viewport = max(0, size.height - titleTop - bottom)

    return ZStack(alignment: .topLeading) {
      photo(width: size.width, height: restTop + LoginLayout.drawerRadius)

      drawer
        .frame(width: size.width, height: size.height)
        .offset(y: isEmailStep ? 0 : restTop)
        .accessibilityHidden(true)

      ScrollViewReader { scroll in
        ScrollView {
          group
            .frame(maxWidth: .infinity)
            .id(ScrollAnchor.top)
        }
        .scrollIndicators(.hidden)
        .scrollDisabled((isEmailStep ? formHeight : contentHeight - LoginLayout.titleInset) <= viewport)
        .onChange(of: isEmailStep) { scroll.scrollTo(ScrollAnchor.top, anchor: .top) }
      }
      .frame(width: size.width, height: viewport)
      .offset(y: titleTop)

      backButton
        .padding(.top, insets.top + LoginLayout.backTop)
        .padding(.leading, insets.leading + LoginLayout.backLeading)
    }
  }

  // MARK: Photo and drawer

  private func photo(width: CGFloat, height: CGFloat) -> some View {
    LoginPalette.photoSlot
      .overlay {
        brand.photo?
          .resizable()
          .scaledToFill()
      }
      .frame(width: width, height: height)
      .clipped()
      .blur(radius: LoginLayout.photoBlur, opaque: true)
      .opacity(LoginLayout.photoOpacity)
      .accessibilityHidden(true)
  }

  private var drawer: some View {
    let radius = isEmailStep ? 0 : LoginLayout.drawerRadius
    return UnevenRoundedRectangle(
      topLeadingRadius: radius, topTrailingRadius: radius, style: .continuous
    )
    .fill(LoginPalette.drawer)
  }

  // MARK: The group that moves as one piece

  private var group: some View {
    VStack(spacing: 0) {
      Text(brand.title)
        .font(font(size: 26 * titleScale, weight: .medium))
        .foregroundStyle(LoginPalette.ink)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(minHeight: LoginLayout.titleHeight)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("login-title")

      statusLine

      ZStack(alignment: .top) {
        methods
          .modifier(LoginStepVisibility(isShowing: !isEmailStep, reduceMotion: reduceMotion))
        emailForm
          .onGeometryChange(for: CGFloat.self) { $0.frame(in: .named(Self.groupSpace)).maxY } action: {
            formHeight = $0 - LoginLayout.rowOverhang
          }
          .modifier(LoginStepVisibility(isShowing: isEmailStep, reduceMotion: reduceMotion))
      }
    }
    .padding(.horizontal, LoginLayout.troubleInset)
    .coordinateSpace(.named(Self.groupSpace))
    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: {
      contentHeight = $0 + LoginLayout.titleInset
    }
  }

  private var statusLine: some View {
    Text(message ?? " ")
      .font(font(size: 12 * scale, weight: .medium))
      .foregroundStyle(LoginPalette.ink)
      .multilineTextAlignment(.center)
      .lineLimit(dynamicTypeSize.isAccessibilitySize ? 3 : 1)
      .minimumScaleFactor(0.75)
      .frame(maxWidth: LoginLayout.statusWidth)
      .frame(height: dynamicTypeSize.isAccessibilitySize ? 48 * scale : LoginLayout.statusHeight * scale)
      .accessibilityHidden(message == nil)
      .accessibilityIdentifier("login-status")
  }

  private var methods: some View {
    VStack(spacing: 0) {
      ForEach(brand.methods, id: \.self) { method in
        LoginRow(
          title: "Continue with \(method.label)",
          fill: method == .email ? LoginPalette.emailRow : LoginPalette.providerRow,
          ink: method == .email ? LoginPalette.ink : LoginPalette.providerInk,
          font: font(size: 14 * scale, weight: .medium),
          scale: scale,
          isDimmed: status.isUnavailable,
          action: { choose(method) }
        ) {
          icon(for: method)
        }
        .disabled(!status.acceptsInput)
        .accessibilityIdentifier("login-\(method.rawValue)")
      }

      Link(destination: brand.supportURL) {
        Text("Trouble signing in?")
          .font(font(size: 12 * scale))
          .foregroundStyle(LoginPalette.trouble)
          .padding(.top, LoginLayout.troubleGap)
          .frame(minHeight: LoginLayout.rowTarget, alignment: .top)
          .contentShape(Rectangle())
      }
      .accessibilityIdentifier("login-trouble")
      .padding(.trailing, LoginLayout.troubleInset)
      .frame(maxWidth: LoginLayout.rowWidth * scale, alignment: .trailing)
      .padding(.top, -LoginLayout.rowOverhang)

      Text(legalText)
        .font(font(size: 11 * scale))
        .foregroundStyle(LoginPalette.legal)
        .tint(LoginPalette.legal)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.top, -LoginLayout.legalOverlap)
        .accessibilityIdentifier("login-legal")
    }
    .padding(.top, LoginLayout.rowsInset)
  }

  private var emailForm: some View {
    VStack(spacing: 0) {
      TextField(
        "Email", text: $email,
        prompt: Text("Email").foregroundStyle(LoginPalette.trouble)
      )
      .textFieldStyle(.plain)
      .font(font(size: 16 * scale))
      .foregroundStyle(LoginPalette.ink)
      .tint(LoginPalette.focus)
      .focused($isEmailFocused)
      .autocorrectionDisabled()
      #if canImport(UIKit)
      .keyboardType(.emailAddress)
      .textContentType(.emailAddress)
      .textInputAutocapitalization(.never)
      #endif
      .submitLabel(.go)
      .onSubmit(sendCode)
      .onChange(of: email) { emailError = nil }
      .padding(.horizontal, 20)
      .frame(maxWidth: LoginLayout.fieldWidth * scale, minHeight: LoginLayout.fieldHeight * scale)
      .background(LoginPalette.field, in: Capsule(style: .continuous))
      .overlay {
        Capsule(style: .continuous)
          .strokeBorder(isEmailFocused ? LoginPalette.focus : LoginPalette.emailRow, lineWidth: 2)
      }
      .contentShape(Rectangle())
      .onTapGesture { isEmailFocused = true }
      .accessibilityIdentifier("login-email-field")

      LoginRow(
        title: "Send sign-in code",
        fill: LoginPalette.sendRow,
        ink: LoginPalette.providerInk,
        font: font(size: 14 * scale, weight: .medium),
        scale: scale,
        isDimmed: status.isUnavailable,
        action: sendCode
      ) {
        EmptyView()
      }
      .disabled(!status.acceptsInput)
      .padding(.top, LoginLayout.sendInset)
      .accessibilityIdentifier("login-send-code")
    }
    .accessibilityAction(.escape, goBack)
  }

  private var backButton: some View {
    Button(action: goBack) {
      Image(systemName: "chevron.left")
        .font(.system(size: 17, weight: .medium))
        .foregroundStyle(LoginPalette.trouble)
        .frame(width: LoginLayout.rowTarget, height: LoginLayout.rowTarget)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .keyboardShortcut(.cancelAction)
    .disabled(!isEmailStep)
    .accessibilityLabel("Back")
    .accessibilityIdentifier("login-back")
    .modifier(LoginStepVisibility(isShowing: isEmailStep, reduceMotion: reduceMotion))
  }

  @ViewBuilder
  private func icon(for method: LoginMethod) -> some View {
    switch method {
    case .google: GoogleMark(size: 16 * scale)
    case .apple: Image(systemName: "apple.logo").font(.system(size: 16 * scale))
    case .email: Image(systemName: "envelope").font(.system(size: 13 * scale, weight: .medium))
    }
  }

  // MARK: Actions

  private func choose(_ method: LoginMethod) {
    switch method {
    case .google: onContinue(.google)
    case .apple: onContinue(.apple)
    case .email:
      isEmailFocused = true
      withAnimation(movement) { isEmailStep = true }
    }
  }

  private func goBack() {
    guard isEmailStep else { return }
    isEmailFocused = false
    emailError = nil
    withAnimation(movement) { isEmailStep = false }
  }

  private func sendCode() {
    guard status.acceptsInput else { return }
    guard let address = LoginEmail.normalized(email) else {
      emailError = "Enter a valid email address."
      isEmailFocused = true
      return
    }
    onContinue(.email(address))
  }

  // MARK: Helpers

  private var message: String? { emailError ?? status.message }

  private var movement: Animation? { reduceMotion ? nil : LoginMotion.move }

  private func font(size: CGFloat, weight: Font.Weight = .regular) -> Font {
    guard let name = brand.fontName else { return .system(size: size, weight: weight) }
    return .custom(name, fixedSize: size).weight(weight)
  }

  private var legalText: AttributedString {
    var terms = AttributedString("Terms")
    terms.link = brand.termsURL
    terms.swiftUI.underlineStyle = .single
    var privacy = AttributedString("Privacy Policy")
    privacy.link = brand.privacyURL
    privacy.swiftUI.underlineStyle = .single
    return AttributedString("By continuing you agree to the ") + terms
      + AttributedString(" and ") + privacy + AttributedString(".")
  }

  private static let groupSpace = "login-group"

  private enum ScrollAnchor { case top }
}

/// 32pt visible inside a 44pt target, at the default text size.
private struct LoginRow<Icon: View>: View {
  let title: String
  let fill: Color
  let ink: Color
  let font: Font
  let scale: CGFloat
  let isDimmed: Bool
  let action: @MainActor () -> Void
  @ViewBuilder let icon: Icon

  var body: some View {
    Button(action: action) {
      HStack(spacing: 9) {
        icon.accessibilityHidden(true)
        Text(title)
          .font(font)
          .multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
      }
      .foregroundStyle(ink)
      .padding(.horizontal, 12)
      .frame(maxWidth: LoginLayout.rowWidth * scale, minHeight: LoginLayout.rowHeight * scale)
      .background(fill, in: Capsule(style: .continuous))
      .opacity(isDimmed ? 0.4 : 1)
      .padding(.vertical, LoginLayout.rowOverhang)
      .frame(minHeight: LoginLayout.rowTarget)
      .contentShape(Rectangle())
    }
    .buttonStyle(LoginPressStyle())
  }
}

private struct LoginPressStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.opacity(configuration.isPressed ? 0.8 : 1)
  }
}

/// Fades one step without touching its layout. The hidden step can't be tapped or read.
private struct LoginStepVisibility: ViewModifier {
  let isShowing: Bool
  let reduceMotion: Bool

  func body(content: Content) -> some View {
    content
      .animation(reduceMotion ? nil : LoginMotion.fade(isShowing: isShowing)) {
        $0.opacity(isShowing ? 1 : 0)
      }
      .allowsHitTesting(isShowing)
      .accessibilityHidden(!isShowing)
  }
}

private extension LoginMethod {
  var label: String {
    switch self {
    case .google: "Google"
    case .apple: "Apple"
    case .email: "email"
    }
  }
}

/// Colors measured from the approved drawing.
private enum LoginPalette {
  static let drawer = Color(loginHex: 0x08090B)
  static let photoSlot = Color(loginHex: 0x232427)
  static let ink = Color(loginHex: 0xFFFFFF)
  static let providerRow = Color(loginHex: 0xFFFFFF)
  static let providerInk = Color(loginHex: 0x000000)
  static let emailRow = Color(loginHex: 0x1B1C20)
  static let sendRow = Color(loginHex: 0xF4F4F5)
  static let field = Color(loginHex: 0x15161A)
  static let focus = Color(loginHex: 0x4D8DF7)
  static let trouble = Color(loginHex: 0xA1A1AA)
  static let legal = Color(loginHex: 0x7A7A82)
}
