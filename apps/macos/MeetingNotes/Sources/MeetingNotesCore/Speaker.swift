import Foundation

public enum MeetingSpeaker: String, Codable, Sendable, CaseIterable {
  case me = "Me"
  case remote = "Remote"
}