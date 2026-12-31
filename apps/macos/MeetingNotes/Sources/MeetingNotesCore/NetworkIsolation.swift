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

public enum MeetingNotesOfflineViolation: Error, Equatable, Sendable {
  /// A network client returned bytes instead of rejecting the offline guard probe.
  case networkResponded
  /// A client recorded one or more outbound attempts during the pipeline run.
  case outboundNetworkUsed(requestCount: Int)
}

public protocol NetworkClient: Sendable {
  /// Implementations that touch the network must call `ledger.recordOutboundRequest()`.
  func fetchResource(at url: URL, ledger: NetworkActivityLedger) throws -> Data
}

/// Default pipeline uses this client; tests swap in a spy or forbid calls.
public struct OfflineNetworkClient: NetworkClient, Sendable {
  public init() {}

  public func fetchResource(at url: URL, ledger: NetworkActivityLedger) throws -> Data {
    throw NSError(
      domain: "MeetingNotes",
      code: 1,
      userInfo: [NSLocalizedDescriptionKey: "Network calls are disabled in the offline meeting-notes pipeline."]
    )
  }
}