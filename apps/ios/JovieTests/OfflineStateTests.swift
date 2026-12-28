import AVFoundation
import Foundation
import Testing
import UIKit
@testable import Jovie

private let locale = Locale(identifier: "en_US")
private let pacific: Calendar = {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "America/Los_Angeles")!
  return calendar
}()

private func moment(_ value: String) -> Date { ISO8601DateFormatter().date(from: value)! }

struct ConnectivityTests {
  @MainActor @Test func shortDropsStayQuiet() async throws {
    let link = Connectivity(isLive: false)
    link.update(connected: false, grace: .milliseconds(200))
    link.update(connected: true)
    try await Task.sleep(for: .milliseconds(400))
    #expect(!link.isOffline)
    link.update(connected: false, grace: .milliseconds(1))
    for _ in 0..<200 where !link.isOffline { try await Task.sleep(for: .milliseconds(10)) }
    #expect(link.isOffline)
    link.update(connected: true)
    #expect(!link.isOffline)
  }

  @Test func savedContentSaysHowOldItIs() {
    let now = moment("2027-01-01T20:00:00Z")
    func fact(_ date: String?) -> String {
      SavedContentAge.fact("This is", from: date.map(moment), now: now, calendar: pacific, locale: locale)
    }
    #expect(fact("2027-01-01T17:12:00Z").hasPrefix("This is from 9:12"))
    #expect(fact("2026-12-31T17:12:00Z") == "This is from yesterday")
    #expect(fact("2026-12-03T17:12:00Z") == "This is from December 3")
    #expect(fact(nil) == "Check your connection")
  }
}

/// A take whose entry can't be written keeps its video and saves on the next try.
@MainActor
struct UnsavedTakeTests {
  @Test func keepsTheTakeUntilItSaves() async throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    defer { try? FileManager.default.removeItem(at: root) }
    let capture = FinishedCapture()
    let model = TeleprompterViewModel(
      proposal: .quickVlog, store: VlogSessionStore(rootURL: root), captureController: capture)
    var saved: VlogSessionRecord?
    model.onSaved = { saved = $0 }
    await model.startRecording()
    // A file where the take's folder should be makes the write fail.
    let folder = try #require(capture.videoURL?.deletingLastPathComponent())
    try FileManager.default.removeItem(at: folder)
    try Data().write(to: folder)
    await model.stopRecording()
    #expect(model.takeProblem == .notSaved && saved == nil)
    await model.retryTake()
    #expect(model.takeProblem == .notSaved && saved == nil)
    try FileManager.default.removeItem(at: folder)
    await model.retryTake()
    #expect(model.takeProblem == nil && saved?.transcript == "Hello from the ferry")
  }

  @Test func saysSoWhenNothingWasRecorded() async {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    defer { try? FileManager.default.removeItem(at: root) }
    let capture = FinishedCapture()
    capture.fails = true
    let model = TeleprompterViewModel(
      proposal: .quickVlog, store: VlogSessionStore(rootURL: root), captureController: capture)
    await model.startRecording()
    await model.stopRecording()
    #expect(model.takeProblem == .notRecorded)
    await model.retryTake()
    #expect(model.takeProblem == nil)
  }
}

@MainActor
private final class FinishedCapture: TeleprompterCaptureControlling {
  let captureSession = AVCaptureSession()
  let isUsingOnDeviceRecognition = false
  let isSpeechRecognitionActive = false
  var onPartialTranscript: ((String) -> Void)?
  var videoURL: URL?
  var fails = false

  func startPreview() async throws {}
  func start(videoURL: URL) async throws { self.videoURL = videoURL }
  func stop() async throws -> TeleprompterCaptureResult {
    guard !fails, let videoURL else { throw TeleprompterCaptureError.recordingFailed }
    return .init(videoURL: videoURL, transcript: "Hello from the ferry", segments: [], usedOnDeviceRecognition: true)
  }
  func cancel() async {}
  func applyDeviceOrientation(_: UIDeviceOrientation) {}
}
