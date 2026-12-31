import Foundation

/// Aligns Me and Remote PCM buffers to a common frame length and optionally applies per-channel gain.
public struct DualChannelMixer: Sendable {
  public var meGain: Float
  public var remoteGain: Float

  public init(meGain: Float = 1, remoteGain: Float = 1) {
    self.meGain = meGain
    self.remoteGain = remoteGain
  }

  public func mixedMono(from audio: DualChannelAudio) -> [Float] {
    let frames = max(audio.me.count, audio.remote.count)
    guard frames > 0 else { return [] }

    var mono = [Float]()
    mono.reserveCapacity(frames)
    for index in 0 ..< frames {
      let meSample = index < audio.me.count ? audio.me[index] * meGain : 0
      let remoteSample = index < audio.remote.count ? audio.remote[index] * remoteGain : 0
      mono.append(meSample + remoteSample)
    }
    return mono
  }

  public func alignedChannels(from audio: DualChannelAudio) -> DualChannelAudio {
    let frames = max(audio.me.count, audio.remote.count)
    guard frames > 0 else {
      return DualChannelAudio(sampleRate: audio.sampleRate, me: [], remote: [])
    }

    func pad(_ samples: [Float], gain: Float) -> [Float] {
      guard samples.count < frames else {
        return samples.map { $0 * gain }
      }
      var out = samples.map { $0 * gain }
      out.append(contentsOf: repeatElement(0, count: frames - samples.count))
      return out
    }

    return DualChannelAudio(
      sampleRate: audio.sampleRate,
      me: pad(audio.me, gain: meGain),
      remote: pad(audio.remote, gain: remoteGain)
    )
  }
}