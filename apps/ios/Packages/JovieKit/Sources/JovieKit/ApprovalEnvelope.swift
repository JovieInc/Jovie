import Foundation

/// Wire fields shared by both native clients. The workspace and decision enums
/// belong to the caller, so an unfamiliar verb can never grant an action.
public struct ApprovalEnvelope<Workspace: Decodable, Decision: Decodable>: Decodable {
  public struct Item: Decodable {
    public let contract: String
    public let id: String
    public let workspace: Workspace
    public let state: String
    public let revision: String
    public let title: String
    public let recommendation: String
    public let protectedScreenshotPath: String?
    public let hasProtectedDesignFrame: Bool?
    public let availableDecisions: [Decision]?
    public let risk: String?
    public let source: String?
    public let facts: [String]?
    public let requestedSchema: ApprovalSchema?
  }

  public let contract: String
  public let workspace: Workspace
  public let pendingCount: Int
  public let items: [Item]
}

public struct ApprovalSchema: Decodable {
  public let required: [String]?
}
