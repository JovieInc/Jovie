import Foundation

public final class NetworkActivityLedger: @unchecked Sendable {
  private let lock = NSLock()
  private var outboundRequestCount = 0

  public init() {}

  public func recordOutboundRequest() {
    lock.lock()
    defer { lock.unlock() }
    outboundRequestCount += 1
  }

  public var totalOutboundRequests: Int {
    lock.lock()
    defer { lock.unlock() }
    return outboundRequestCount
  }

  public func reset() {
    lock.lock()
    defer { lock.unlock() }
    outboundRequestCount = 0
  }
}

public protocol NetworkClient: Sendable {
  func fetchResource(at url: URL) throws -> Data
}

/// Default pipeline uses this client; tests swap in a spy or forbid calls.
public struct OfflineNetworkClient: NetworkClient, Sendable {
  public init() {}

  public func fetchResource(at url: URL) throws -> Data {
    throw NSError(
      domain: "MeetingNotes",
      code: 1,
      userInfo: [NSLocalizedDescriptionKey: "Network calls are disabled in the offline meeting-notes pipeline."]
    )
  }
}