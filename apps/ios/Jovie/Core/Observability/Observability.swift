import Foundation

enum Observability {
  private static var provider: ObservabilityProvider = NoopObservabilityProvider()
  private static let providerLock = NSLock()

  // Test recorders are confined to the actor or task that owns their scope.
  private struct TestingProvider: @unchecked Sendable {
    let provider: ObservabilityProvider
  }

  @TaskLocal private static var testingProvider: TestingProvider?

  static func configure(
    environment: String,
    release: String = Bundle.main.observabilityReleaseName,
    buildNumber: String = Bundle.main.observabilityBuildNumber,
    dsn: String?,
    ingestURL: URL? = nil,
    ingestSecret: String? = nil,
    isEnabled: Bool = true
  ) {
    let configuration = ObservabilityConfiguration(
      dsn: dsn,
      environment: environment,
      release: release,
      buildNumber: buildNumber,
      isEnabled: isEnabled
    )

    let replacementProvider: ObservabilityProvider

#if os(iOS)
    if configuration.isEnabled,
       let dsn = configuration.dsn,
       !dsn.isEmpty
    {
      replacementProvider = SentryObservabilityProvider(dsn: dsn)
    } else {
      replacementProvider = NoopObservabilityProvider()
    }

#else
    replacementProvider = NoopObservabilityProvider()
#endif
    replacementProvider.configure(configuration)
    replaceProvider(replacementProvider)

#if os(iOS)
    let usesSentry = configuration.isEnabled
      && configuration.dsn?.isEmpty == false
    MetricKitReporter.shared.configure(
      ingestURL: ingestURL,
      ingestSecret: ingestSecret,
      release: configuration.release,
      environment: configuration.environment,
      isEnabled: configuration.isEnabled && !usesSentry
    )
#endif
  }

  static func withTestingProvider(
    _ provider: ObservabilityProvider,
    operation: () throws -> Void
  ) rethrows {
    try $testingProvider.withValue(TestingProvider(provider: provider), operation: operation)
  }

  static func withAsyncTestingProvider(
    _ provider: ObservabilityProvider,
    isolation: isolated (any Actor)? = #isolation,
    operation: () async throws -> Void
  ) async rethrows {
    try await $testingProvider.withValue(
      TestingProvider(provider: provider),
      operation: operation,
      isolation: isolation
    )
  }

  static func captureError(
    _ error: Error,
    event: ObservabilityEvent,
    context: ObservabilityContext = [:]
  ) {
    currentProvider().captureError(
      error,
      event: event,
      context: ObservabilityRedactor.sanitizedContext(context)
    )
  }

  static func captureMessage(
    _ event: ObservabilityEvent,
    level: ObservabilityLevel = .info,
    context: ObservabilityContext = [:]
  ) {
    currentProvider().captureMessage(
      event,
      level: level,
      context: ObservabilityRedactor.sanitizedContext(context)
    )
  }

  static func addBreadcrumb(
    _ event: ObservabilityEvent,
    level: ObservabilityLevel = .info,
    context: ObservabilityContext = [:]
  ) {
    currentProvider().addBreadcrumb(
      event,
      level: level,
      context: ObservabilityRedactor.sanitizedContext(context)
    )
  }

  static func setUser(id: String) {
    let trimmedID = id.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedID.isEmpty else { return }
    currentProvider().setUser(id: trimmedID)
  }

  static func clearUser() {
    currentProvider().clearUser()
  }

  static func setTag(key: String, value: String) {
    let sanitizedKey = key.trimmingCharacters(in: .whitespacesAndNewlines)
    let sanitizedValue = value.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !sanitizedKey.isEmpty, !sanitizedValue.isEmpty else { return }
    currentProvider().setTag(key: sanitizedKey, value: sanitizedValue)
  }

  static func startSpan(
    name: ObservabilityEvent,
    context: ObservabilityContext = [:]
  ) -> ObservabilitySpan {
    currentProvider().startSpan(
      name: name,
      context: ObservabilityRedactor.sanitizedContext(context)
    )
  }

  private static func currentProvider() -> ObservabilityProvider {
    if let testingProvider { return testingProvider.provider }
    providerLock.lock()
    defer { providerLock.unlock() }
    return provider
  }

  private static func replaceProvider(_ replacement: ObservabilityProvider) {
    providerLock.lock()
    provider = replacement
    providerLock.unlock()
  }
}

extension Bundle {
  var observabilityBuildNumber: String {
    object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0"
  }

  var observabilityReleaseName: String {
    let bundleIdentifier = bundleIdentifier ?? "ie.jov.Jovie"
    let version = object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
    return "\(bundleIdentifier)@\(version)+\(observabilityBuildNumber)"
  }
}
