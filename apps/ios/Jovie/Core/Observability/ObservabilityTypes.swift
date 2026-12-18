import Foundation

typealias ObservabilityContext = [String: Any]

enum ObservabilityLevel: Equatable {
  case debug
  case info
  case warning
  case error
  case fatal
}

enum ObservabilityEvent: String, CaseIterable, Equatable {
  case authStart = "auth_start"
  case authSheetOpened = "auth_sheet_opened"
  case authProviderSelected = "auth_provider_selected"
  case authCallbackReceived = "auth_callback_received"
  case authCallbackURLParsed = "auth_callback_url_parsed"
  /// Terminal user dismiss of the system auth sheet. Never a failure.
  case authCancelled = "auth_cancelled"
  /// Terminal auth failure (URL build, session start, provider, exchange).
  case authFailed = "auth_failed"
  /// Non-terminal presentation retry before another sheet open. Not cancel/fail.
  case authPresentationRetry = "auth_presentation_retry"
  case nativeAuthExchangeStarted = "native_auth_exchange_started"
  case nativeAuthExchangeSucceeded = "native_auth_exchange_succeeded"
  case nativeAuthExchangeFailed = "native_auth_exchange_failed"
  case nativeSessionPersisted = "native_session_persisted"
  case appRouteAfterLogin = "app_route_after_login"
  case deepLinkReceived = "deep_link_received"
  case deepLinkParseFailed = "deep_link_parse_failed"
  case deepLinkRouteMatched = "deep_link_route_matched"
  case deepLinkRouteUnmatched = "deep_link_route_unmatched"
  case chatFirstTokenTimeout = "chat_first_token_timeout"
  case profileImportFailed = "profile_import_failed"
  case chatEntityTokenUnmappedKind = "chat_entity_token_unmapped_kind"
  case voiceCaptureStarted = "voice_capture_started"
  case voiceTranscriptionCompleted = "voice_transcription_completed"
  case teleprompterRecordingStarted = "teleprompter_recording_started"
  case teleprompterRecordingCompleted = "teleprompter_recording_completed"
  case teleprompterRecordingFailed = "teleprompter_recording_failed"
  /// Identity share stage: public URL copied to pasteboard. Not delivery.
  case profileUrlCopied = "profile_url_copied"
  /// Identity share stage: system share sheet presented. Not recipient visit.
  case profileSharePresented = "profile_share_presented"
  /// Identity first-value land completed. Funnel denominator — not chat activation.
  case identityFirstValueSeen = "identity_first_value_seen"
  /// Empty chat home visible after Identity. Stage only — not activation.
  case chatEmptyHomeSeen = "chat_empty_home_seen"
  /// Empty chat still visible ~30s with no first send started. Stall signal, not fail.
  case chatEmptyHomeDwell = "chat_empty_home_dwell"
  /// First post-Identity chat send authorized. No prompt text.
  case chatFirstSendStarted = "chat_first_send_started"
  /// First post-Identity chat send completed without fail/cancel.
  case chatFirstSendSucceeded = "chat_first_send_succeeded"
  /// First post-Identity chat send cancelled. Never a failure.
  case chatFirstSendCancelled = "chat_first_send_cancelled"
  /// First post-Identity chat send failed. Distinct from cancel.
  case chatFirstSendFailed = "chat_first_send_failed"
  /// A photo deck finished building; context carries each stage's count.
  case photoDeckBuilt = "photo_deck_built"
  /// A photo deck came back empty with photos visible and today's deck
  /// not yet swiped. Always a bug or a library state worth seeing.
  case photoDeckEmpty = "photo_deck_empty"
}

struct ObservabilityConfiguration: Equatable {
  let dsn: String?
  let environment: String
  let release: String
  let buildNumber: String
  let platform: String
  let isEnabled: Bool

  init(
    dsn: String?,
    environment: String,
    release: String,
    buildNumber: String,
    platform: String = "ios",
    isEnabled: Bool = true
  ) {
    self.dsn = dsn?.trimmingCharacters(in: .whitespacesAndNewlines)
    self.environment = environment.trimmingCharacters(in: .whitespacesAndNewlines)
    self.release = release.trimmingCharacters(in: .whitespacesAndNewlines)
    self.buildNumber = buildNumber.trimmingCharacters(in: .whitespacesAndNewlines)
    self.platform = platform.trimmingCharacters(in: .whitespacesAndNewlines)
    self.isEnabled = isEnabled
  }
}

protocol ObservabilitySpan {
  func finish()
}

protocol ObservabilityProvider: AnyObject {
  func configure(_ configuration: ObservabilityConfiguration)
  func captureError(_ error: Error, event: ObservabilityEvent, context: ObservabilityContext)
  func captureMessage(_ event: ObservabilityEvent, level: ObservabilityLevel, context: ObservabilityContext)
  func addBreadcrumb(_ event: ObservabilityEvent, level: ObservabilityLevel, context: ObservabilityContext)
  func setUser(id: String)
  func clearUser()
  func setTag(key: String, value: String)
  func startSpan(name: ObservabilityEvent, context: ObservabilityContext) -> ObservabilitySpan
}
