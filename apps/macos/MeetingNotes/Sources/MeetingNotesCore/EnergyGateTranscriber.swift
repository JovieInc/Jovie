import Foundation

/// Test-oriented transcriber: labels windows by whichever channel carries more energy.
public struct EnergyGateTranscriber: MeetingTranscriber, Sendable {
  public var windowSeconds: Double
  public var mePhrase: String
  public var remotePhrase: String

  public init(
    windowSeconds: Double = 2,
    mePhrase: String = "Me spoke in this window.",
    remotePhrase: String = "Remote spoke in this window."
  ) {
    self.windowSeconds = windowSeconds
    self.mePhrase = mePhrase
    self.remotePhrase = remotePhrase
  }

  public func transcribe(alignedAudio: DualChannelAudio) throws -> [TranscriptSegment] {
    let sampleRate = alignedAudio.sampleRate
    guard sampleRate > 0 else { return [] }
    let windowFrames = max(1, Int(windowSeconds * Double(sampleRate)))
    let frameCount = max(alignedAudio.me.count, alignedAudio.remote.count)
    guard frameCount > 0 else { return [] }

    var segments: [TranscriptSegment] = []
    var startFrame = 0
    var windowIndex = 0
    while startFrame < frameCount {
      let endFrame = min(frameCount, startFrame + windowFrames)
      let meEnergy = energy(
        alignedAudio.me,
        start: startFrame,
        end: endFrame
      )
      let remoteEnergy = energy(
        alignedAudio.remote,
        start: startFrame,
        end: endFrame
      )
      let speaker: MeetingSpeaker
      let phrase: String
      if meEnergy <= 0.0001 && remoteEnergy <= 0.0001 {
        startFrame = endFrame
        windowIndex += 1
        continue
      } else if meEnergy >= remoteEnergy {
        speaker = .me
        phrase = mePhrase
      } else {
        speaker = .remote
        phrase = remotePhrase
      }
      let startSeconds = Double(startFrame) / Double(sampleRate)
      let endSeconds = Double(endFrame) / Double(sampleRate)
      segments.append(
        TranscriptSegment(
          speaker: speaker,
          startSeconds: startSeconds,
          endSeconds: endSeconds,
          text: "\(phrase) (window \(windowIndex + 1))"
        )
      )
      startFrame = endFrame
      windowIndex += 1
    }
    return segments
  }

  private func energy(_ samples: [Float], start: Int, end: Int) -> Float {
    guard start < end, start < samples.count else { return 0 }
    let upper = min(end, samples.count)
    var total: Float = 0
    for index in start ..< upper {
      let sample = samples[index]
      total += sample * sample
    }
    return total / Float(upper - start)
  }
}