import Foundation
import Observation

/// How the prompt advances while recording (JOV-5075). Voice follow is the
/// default; the speed override is a deliberate user escape hatch.
enum TeleprompterFollowMode: String, Equatable, Sendable {
  case voice
  case auto
}

/// Overlay presentations. Same overlay, two framings (JOV-5075): the notch
/// strip keeps the script next to the camera; fullscreen enlarges the script
/// for rehearsal-style reading.
enum TeleprompterPresentationMode: String, Equatable, Sendable, CaseIterable {
  case notch
  case fullscreen

  var title: String {
    switch self {
    case .notch: return "Notch"
    case .fullscreen: return "Full"
    }
  }
}

enum TeleprompterOverlayVisibility: String, Equatable, Sendable {
  case visible
  case liveOnly
}

enum TeleprompterFramingGrid: String, Equatable, Sendable {
  case off
  case thirds
}

enum TeleprompterPromptFeedback: String, Equatable, Sendable {
  case idle
  case useful
  case notUseful
  case queuedOffline
}

/// One slot in the bottom control sheet's thumb cluster (JOV-5343). Every
/// case maps to a control the overlay already exposes — the sheet only
/// repositions them within one-hand reach; it adds no new capture behavior.
enum TeleprompterSheetControl: String, Equatable, Sendable, CaseIterable {
  case editScript
  case presentation
  case speedOverride
  case peek
  case grid
  case close
  case usefulFeedback
  case passFeedback
  case scriptMode
}

/// BMC-style bottom sheet layout contract (JOV-5343): a fixed 2×3 thumb
/// cluster beside the record control. Kept as pure data so the one-hand
/// layout stays unit-testable without a simulator.
enum TeleprompterControlSheet {
  static let clusterRowCount = 2
  static let clusterColumnCount = 3

  /// Row 1 sits nearest the record control (primary thumb zone).
  static func cluster(
    for contentMode: TeleprompterContentMode
  ) -> [[TeleprompterSheetControl]] {
    switch contentMode {
    case .script:
      [
        [.editScript, .presentation, .speedOverride],
        [.peek, .grid, .close],
      ]
    case .prompt:
      [
        [.usefulFeedback, .passFeedback, .scriptMode],
        [.peek, .grid, .close],
      ]
    }
  }
}

/// Pure speed-override math (unit-testable without audio/camera hardware):
/// advances the prompt at a fixed reading speed from the word where auto
/// mode was engaged.
struct TeleprompterAutoScroller: Equatable, Sendable {
  static let defaultWordsPerMinute: Double = 130
  static let minimumWordsPerMinute: Double = 60
  static let maximumWordsPerMinute: Double = 220

  var wordsPerMinute: Double = Self.defaultWordsPerMinute

  func wordIndex(
    startIndex: Int,
    elapsedSeconds: TimeInterval,
    wordCount: Int
  ) -> Int {
    guard wordCount > 0, elapsedSeconds > 0 else {
      return min(max(startIndex, 0), wordCount)
    }
    let advanced = startIndex + Int(elapsedSeconds * wordsPerMinute / 60)
    return min(max(advanced, 0), wordCount)
  }
}

/// Teleprompter overlay state (JOV-5075): owns the karaoke follower, the
/// capture controller, and the on-disk vlog session. The script auto-loads
/// from the chat proposal and stays editable until recording starts.
@MainActor
@Observable
final class TeleprompterViewModel {
  nonisolated static let defaultOverlayAutoResumeDelay: Duration = .seconds(3)

  let proposal: MobileChatVideoProposalPayload
  var scriptTitle: String
  var scriptText: String

  private(set) var follower: KaraokeScriptFollower
  var presentationMode: TeleprompterPresentationMode = .notch
  var contentMode: TeleprompterContentMode = .script
  private(set) var overlayVisibility: TeleprompterOverlayVisibility = .visible
  private(set) var framingGrid: TeleprompterFramingGrid = .off
  private(set) var promptFeedback: TeleprompterPromptFeedback = .idle
  private(set) var pendingPromptFeedback: TeleprompterPromptFeedback?
  private(set) var followMode: TeleprompterFollowMode = .voice
  var speedWordsPerMinute: Double = TeleprompterAutoScroller.defaultWordsPerMinute
  private(set) var speechRevision = 0
  var isEditingScript = false

  private(set) var isStarting = false
  private(set) var isRecording = false
  private(set) var isFinishing = false
  private(set) var elapsedSeconds: TimeInterval = 0
  private(set) var errorMessage: String?
  /// The camera is off for Jovie, and only Settings can change that.
  private(set) var isCameraOff = false
  private(set) var takeProblem: TeleprompterTakeProblem?
  private var isFixture = false

  let captureController: any TeleprompterCaptureControlling
  private let store: VlogSessionStore
  private var activeRecord: VlogSessionRecord?
  /// Bumped on start and cancel so a late Start cannot resurrect a dismissed take.
  private var recordingOperationID: UInt64 = 0
  private var autoScroller = TeleprompterAutoScroller()
  private var autoStartIndex = 0
  private var autoStartElapsed: TimeInterval = 0
  private var autoIndex = 0
  private var tickerTask: Task<Void, Never>?
  private var overlayAutoResumeTask: Task<Void, Never>?
  private let overlayAutoResumeDelay: Duration
  private let overlayAutoResumeSleeper: (Duration) async -> Void

  /// Called after a recording is saved to the on-disk session store. The
  /// shell uses this to dismiss the overlay and surface Library.
  var onSaved: ((VlogSessionRecord) -> Void)?

  init(
    proposal: MobileChatVideoProposalPayload,
    store: VlogSessionStore = .localDocuments(),
    overlayAutoResumeDelay: Duration = TeleprompterViewModel.defaultOverlayAutoResumeDelay,
    overlayAutoResumeSleeper: @escaping (Duration) async -> Void = { duration in
      try? await Task.sleep(for: duration)
    },
    // Default-argument expressions are evaluated outside the enclosing
    // @MainActor context. Keep the default inert and construct the actor-
    // isolated controller inside this initializer instead.
    captureController: (any TeleprompterCaptureControlling)? = nil
  ) {
    self.proposal = proposal
    scriptTitle = proposal.title
    scriptText = proposal.script
    follower = KaraokeScriptFollower(script: proposal.script)
    contentMode = proposal.initialContentMode
    self.store = store
    self.overlayAutoResumeDelay = overlayAutoResumeDelay
    self.overlayAutoResumeSleeper = overlayAutoResumeSleeper
    self.captureController = captureController ?? TeleprompterCaptureController()
  }

  var displayWords: [String] {
    follower.displayWords
  }

  var alignment: KaraokeAlignment {
    follower.alignment
  }

  var currentWordIndex: Int {
    switch followMode {
    case .voice:
      return follower.nextWordIndex
    case .auto:
      return autoIndex
    }
  }

  var isUsingOnDeviceRecognition: Bool {
    captureController.isUsingOnDeviceRecognition
  }

  var progress: Double {
    follower.progress
  }

  var promptText: String {
    proposal.prompt ?? proposal.title
  }

  func setOverlayVisible(_ isVisible: Bool) {
    overlayAutoResumeTask?.cancel()
    overlayVisibility = isVisible ? .visible : .liveOnly
    guard !isVisible else { return }

    overlayAutoResumeTask = Task { [weak self, overlayAutoResumeDelay, overlayAutoResumeSleeper] in
      await overlayAutoResumeSleeper(overlayAutoResumeDelay)
      guard !Task.isCancelled else { return }
      self?.overlayVisibility = .visible
    }
  }

  func setFramingGridEnabled(_ isEnabled: Bool) {
    framingGrid = isEnabled ? .thirds : .off
  }

  func submitPromptFeedback(_ feedback: TeleprompterPromptFeedback) {
    guard feedback == .useful || feedback == .notUseful else { return }
    promptFeedback = feedback
    pendingPromptFeedback = feedback
    do {
      _ = try store.queuePromptFeedback(
        proposalID: proposal.id,
        feedback: feedback.rawValue
      )
      promptFeedback = .queuedOffline
    } catch {
      promptFeedback = .idle
      pendingPromptFeedback = nil
      errorMessage = "Couldn't save feedback on this iPhone. Try again."
    }
  }

  func showFixture(_ fixture: LaunchFixtures.Overlay) {
    isFixture = true
    isCameraOff = fixture == .camera
    if fixture == .takeNotSaved { takeProblem = .notSaved }
  }

  func startPreview() async {
    guard !isFixture else { return }
    errorMessage = nil
    do {
      try await captureController.startPreview()
      isCameraOff = false
    } catch {
      isCameraOff = (error as? TeleprompterCaptureError) == .cameraDenied
      errorMessage = (error as? LocalizedError)?.errorDescription
        ?? "Couldn't start the camera preview."
    }
  }

  /// Inline script edit (pre-recording only): rebuild the follower so the
  /// prompt tracks the edited text from the top.
  func commitScriptEdits() {
    isEditingScript = false
    guard !isRecording else { return }
    follower = KaraokeScriptFollower(script: scriptText)
    followMode = .voice
    autoIndex = 0
  }

  /// Tap-to-seek: jump the prompt to a word and keep voice-following from
  /// there.
  func seek(to wordIndex: Int) {
    follower.resume(at: wordIndex)
    followMode = .voice
  }

  /// Speed override: advance at `speedWordsPerMinute` from the current word,
  /// independent of the speech track. Voice follow keeps ingesting in the
  /// background so returning to voice mode re-syncs cleanly.
  func engageSpeedOverride() {
    guard followMode != .auto else { return }
    autoScroller.wordsPerMinute = speedWordsPerMinute
    autoStartIndex = follower.nextWordIndex
    autoStartElapsed = elapsedSeconds
    autoIndex = follower.nextWordIndex
    followMode = .auto
  }

  func resumeVoiceFollow() {
    followMode = .voice
  }

  func startRecording() async {
    guard !isRecording, !isStarting, !isFinishing else { return }
    recordingOperationID &+= 1
    let operationID = recordingOperationID
    errorMessage = nil
    isEditingScript = false
    isStarting = true
    defer { isStarting = false }

    follower = KaraokeScriptFollower(script: scriptText)
    followMode = .voice
    autoIndex = 0
    elapsedSeconds = 0

    do {
      let (record, videoURL) = try store.create(
        scriptTitle: scriptTitle,
        scriptText: scriptText
      )
      activeRecord = record

      captureController.onPartialTranscript = { [weak self] transcript in
        guard let self else { return }
        // Keep ingesting in every follow mode so voice re-sync is instant.
        self.follower.ingest(transcript: transcript)
        if !transcript.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
          self.speechRevision += 1
        }
      }

      try await captureController.start(videoURL: videoURL)
      guard recordingOperationID == operationID else {
        await captureController.cancel()
        return
      }
      isRecording = true
      startTicker()
    } catch {
      guard recordingOperationID == operationID else {
        await captureController.cancel()
        return
      }
      isCameraOff = (error as? TeleprompterCaptureError) == .cameraDenied
      errorMessage = (error as? LocalizedError)?.errorDescription
        ?? "Couldn't start the recording."
      markActiveRecordFailed()
      await captureController.cancel()
    }
  }

  func stopRecording() async {
    guard isRecording, !isFinishing else { return }
    isFinishing = true
    defer { isFinishing = false }
    stopTicker()

    do {
      let result = try await captureController.stop()
      isRecording = false

      guard var record = activeRecord else { return }
      record.status = .completed
      record.endedAt = Date()
      record.transcript = result.transcript
      record.segments = result.segments
      save(record)
    } catch {
      isRecording = false
      takeProblem = .notRecorded
      markActiveRecordFailed()
      await captureController.cancel()
    }
  }

  /// The video is already on this iPhone. If its entry can't be written, keep
  /// both and let the person try again instead of losing the take.
  private func save(_ record: VlogSessionRecord) {
    do {
      try store.save(record)
      activeRecord = nil
      takeProblem = nil
      onSaved?(record)
    } catch {
      activeRecord = record
      takeProblem = .notSaved
    }
  }

  func retryTake() async {
    switch takeProblem {
    case .notSaved:
      if let activeRecord { save(activeRecord) }
    case .notRecorded:
      takeProblem = nil
      await startPreview()
    case nil: break
    }
  }

  /// Dismiss path: close the capture file before deleting the private draft.
  /// A failed deletion keeps the overlay visible so the creator is never left
  /// with hidden, unreviewable media.
  func cancelRecording() async -> Bool {
    guard !isFinishing else { return false }
    isFinishing = true
    defer { isFinishing = false }
    recordingOperationID &+= 1

    overlayAutoResumeTask?.cancel()
    overlayAutoResumeTask = nil
    stopTicker()
    let cancelledRecord = activeRecord
    isRecording = false
    await captureController.cancel()

    guard let record = cancelledRecord else { return true }
    do {
      try store.delete(record)
      if activeRecord?.id == record.id {
        activeRecord = nil
      }
      return true
    } catch {
      errorMessage = "Couldn't discard this private take. Try again before closing."
      return false
    }
  }

  private func startTicker() {
    tickerTask?.cancel()
    tickerTask = Task { [weak self] in
      var last = ContinuousClock.now
      while !Task.isCancelled {
        try? await Task.sleep(for: .milliseconds(100))
        guard let self, !Task.isCancelled else { return }
        let now = ContinuousClock.now
        let delta = last.duration(to: now)
        last = now
        guard self.isRecording else { continue }
        self.elapsedSeconds +=
          Double(delta.components.seconds)
          + Double(delta.components.attoseconds) / 1e18
        if self.followMode == .auto {
          self.autoIndex = self.autoScroller.wordIndex(
            startIndex: self.autoStartIndex,
            elapsedSeconds: self.elapsedSeconds - self.autoStartElapsed,
            wordCount: self.follower.displayWords.count
          )
        }
      }
    }
  }

  private func stopTicker() {
    tickerTask?.cancel()
    tickerTask = nil
  }

  private func markActiveRecordFailed() {
    guard var record = activeRecord else { return }
    record.status = .failed
    record.endedAt = Date()
    try? store.save(record)
    activeRecord = nil
  }
}
