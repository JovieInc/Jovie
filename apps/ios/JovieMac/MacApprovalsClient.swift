import Foundation

struct MacApprovalsClient: Sendable {
  private struct Envelope: Decodable {
    let contract: String
    let workspace: MobileWorkspaceMode
    let pendingCount: Int
    let items: [Item]
  }

  private struct Item: Decodable {
    let contract: String
    let id: String
    let workspace: MobileWorkspaceMode
    let state: String
    let revision: String
    let title: String
    let recommendation: String
    let protectedScreenshotPath: String?
  }

  private static let contract = "jovie.approval/v1"

  let baseURL: URL
  let userID: String
  let ownership: NativeSessionOwnership
  var session: URLSession = Self.readSession

  private static let readSession: URLSession = {
    let configuration = URLSessionConfiguration.jovieMobile
    configuration.httpShouldSetCookies = false
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    return URLSession(configuration: configuration)
  }()

  func approvals(workspace: MobileWorkspaceMode, sequence: Int) async throws -> MacApprovalPreviewObservation {
    let url = baseURL.appending(path: "/api/mobile/v1/approvals")
      .appending(queryItems: [.init(name: "workspace", value: workspace.rawValue)])
    do {
      let data = try await read(url, accepting: "application/json")
      return try Self.observation(from: data, workspace: workspace, sequence: sequence)
    } catch APIClientError.requestFailed(statusCode: 403) {
      throw MacApprovalAccessDenied()
    }
  }

  static func observation(
    from data: Data, workspace: MobileWorkspaceMode, sequence: Int
  ) throws -> MacApprovalPreviewObservation {
    let envelope = try JSONDecoder().decode(Envelope.self, from: data)
    guard envelope.contract == contract, envelope.workspace == workspace,
          envelope.pendingCount == envelope.items.count,
          Set(envelope.items.map(\.id)).count == envelope.pendingCount else {
      throw APIClientError.invalidResponse
    }
    let cards = try envelope.items.map { item in
      guard item.contract == contract, item.workspace == workspace, item.state == "open",
            !item.id.isEmpty, !item.revision.isEmpty else { throw APIClientError.invalidResponse }
      let path = workspace == .ovie ? Self.protectedEvidencePath(item.protectedScreenshotPath) : nil
      return MacApprovalPreviewCard(
        id: item.id, question: item.title, recommendation: item.recommendation,
        evidenceRevision: path.map { _ in item.revision }, evidencePath: path
      )
    }
    return .init(workspace: workspace, sequence: sequence, pending: cards)
  }

  static func protectedEvidencePath(_ value: String?) -> String? {
    guard let value, value.wholeMatch(
      of: /\/api\/admin\/hud\/visual-qa\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9_-]{1,80}\/after/
    ) != nil else { return nil }
    return value
  }

  func evidence(for key: MacApprovalEvidenceKey) async throws -> Data {
    guard key.workspace == .ovie, let path = Self.protectedEvidencePath(key.path) else {
      throw APIClientError.invalidResponse
    }
    return try await read(baseURL.appending(path: path), accepting: "image/png, image/jpeg", canExpireSession: false)
  }

  private func read(
    _ url: URL, accepting media: String, canExpireSession: Bool = true,
    retry: NativeRequestAuthorization? = nil
  ) async throws -> Data {
    try Task.checkCancellation()
    let authorization = try retry ?? NativeSessionTokenStore.ownedRequestAuthorization(
      ifOwnedBy: ownership, for: userID
    )
    var request = URLRequest(url: url)
    request.httpMethod = "GET"
    request.setValue("Bearer \(authorization.bearerToken)", forHTTPHeaderField: "Authorization")
    request.setValue(media, forHTTPHeaderField: "Accept")
    let (data, response) = try await session.data(for: request, delegate: MacApprovalReadDelegate.shared)
    try Task.checkCancellation()
    guard let response = response as? HTTPURLResponse else { throw APIClientError.invalidResponse }
    if response.statusCode == 401, canExpireSession {
      let next = try NativeSessionTokenStore.resolveUnauthorized(
        authorizedBy: authorization, allowRetry: retry == nil
      )
      return try await read(url, accepting: media, retry: next)
    }
    _ = try NativeSessionTokenStore.ownedRequestAuthorization(ifOwnedBy: ownership, for: userID)
    guard response.statusCode == 200 else {
      throw APIClientError.requestFailed(statusCode: response.statusCode)
    }
    NativeSessionTokenStore.refresh(from: response, authorizedBy: authorization)
    return data
  }
}

private final class MacApprovalReadDelegate: NSObject, URLSessionTaskDelegate {
  static let shared = MacApprovalReadDelegate()

  func urlSession(
    _: URLSession, task _: URLSessionTask, willPerformHTTPRedirection _: HTTPURLResponse,
    newRequest _: URLRequest
  ) async -> URLRequest? { nil }
}
