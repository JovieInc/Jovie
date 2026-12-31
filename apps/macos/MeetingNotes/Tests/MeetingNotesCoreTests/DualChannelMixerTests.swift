import XCTest

@testable import MeetingNotesCore

final class DualChannelMixerTests: XCTestCase {
  func testAlignedChannelsPadsShorterSide() {
    let audio = DualChannelAudio(sampleRate: 16_000, me: [0.5, 0.25], remote: [0.1])
    let mixer = DualChannelMixer(meGain: 2, remoteGain: 3)
    let aligned = mixer.alignedChannels(from: audio)
    XCTAssertEqual(aligned.me, [1, 0.5, 0])
    XCTAssertEqual(aligned.remote, [0.3, 0, 0])
  }

  func testMixedMonoSumsAlignedChannels() {
    let audio = DualChannelAudio(sampleRate: 8_000, me: [1, 0], remote: [0, 1])
    let mono = DualChannelMixer().mixedMono(from: audio)
    XCTAssertEqual(mono, [1, 1])
  }
}