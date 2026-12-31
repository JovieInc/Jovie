import Foundation

@testable import MeetingNotesCore

enum TestAudioFactory {
  static func tone(sampleRate: Int, seconds: Double, frequency: Double, amplitude: Float = 0.5) -> [Float] {
    let frames = Int(seconds * Double(sampleRate))
    guard frames > 0 else { return [] }
    var samples = [Float]()
    samples.reserveCapacity(frames)
    for index in 0 ..< frames {
      let t = Double(index) / Double(sampleRate)
      let value = sin(2 * Double.pi * frequency * t) * Double(amplitude)
      samples.append(Float(value))
    }
    return samples
  }

  static func dualChannelFixture(
    sampleRate: Int = 16_000,
    durationSeconds: Double = 60
  ) -> DualChannelAudio {
    let half = durationSeconds / 2
    let silentFrames = Int(half * Double(sampleRate))
    let meActive = tone(sampleRate: sampleRate, seconds: half, frequency: 300, amplitude: 0.8)
    let meSilent = Array(repeating: Float(0), count: silentFrames)
    let remoteSilent = Array(repeating: Float(0), count: silentFrames)
    let remoteActive = tone(sampleRate: sampleRate, seconds: half, frequency: 900, amplitude: 0.8)
    return DualChannelAudio(
      sampleRate: sampleRate,
      me: meActive + meSilent,
      remote: remoteSilent + remoteActive
    )
  }
}