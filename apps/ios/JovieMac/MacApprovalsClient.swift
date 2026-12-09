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
    let hasProtectedDesignFrame: Bool?
    let availableDecisions: [MacApprovalDecision]?
  }

  private struct DecisionBody: Encodable {
    let decision: MacApprovalDecision
    let revision: String
    let via = "app"
  }

  private struct DecisionResponse: Decodable {
    let decision: MacApprovalDecision
    let observation: Envelope
  }

  private struct DecisionFailure: Decodable {
    let error: String
  }

  private static let contract = "jovie.approval/v1"

  let baseURL: URL
  let userID: String
  let ownership: NativeSessionOwnership
  var session: URLSession = Self.approvalSession

  private static let approvalSession: URLSession = {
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
    try observation(
      JSONDecoder().decode(Envelope.self, from: data), workspace: workspace, sequence: sequence
    )
  }

  private static func observation(
    _ envelope: Envelope, workspace: MobileWorkspaceMode, sequence: Int
  ) throws -> MacApprovalPreviewObservation {
    guard envelope.contract == contract, envelope.workspace == workspace,
          envelope.pendingCount == envelope.items.count,
          Set(envelope.items.map(\.id)).count == envelope.pendingCount else {
      throw APIClientError.invalidResponse
    }
    let cards = try envelope.items.map { item in
      guard item.contract == contract, item.workspace == workspace, item.state == "open",
            !item.id.isEmpty, !item.revision.isEmpty else { throw APIClientError.invalidResponse }
      let path: String?
      if workspace == .ovie {
        path = item.hasProtectedDesignFrame == true
          ? Self.designFramePath(cardID: item.id, revision: item.revision)
          : Self.protectedEvidencePath(item.protectedScreenshotPath)
      } else {
        path = nil
      }
      return MacApprovalPreviewCard(
        id: item.id, question: item.title, recommendation: item.recommendation,
        evidenceRevision: path.map { _ in item.revision }, evidencePath: path,
        revision: item.revision, availableDecisions: workspace == .ovie ? item.availableDecisions ?? [] : []
      )
    }
    return .init(workspace: workspace, sequence: sequence, pending: cards)
  }

  func decide(_ decision: MacApprovalDecisionRequest) async throws -> MacApprovalPreviewObservation {
    let request = try Self.decisionRequest(baseURL: baseURL, decision)
    let data: Data
    do {
      data = try await send(request)
    } catch APIClientError.requestFailed(statusCode: 409) {
      throw MacApprovalDecisionError.changed
    } catch APIClientError.requestFailed(statusCode: 410) {
      throw MacApprovalDecisionError.changed
    }
    return try Self.decisionObservation(from: data, request: decision)
  }

  static func decisionRequest(
    baseURL: URL, _ input: MacApprovalDecisionRequest
  ) throws -> URLRequest {
    guard input.workspace == .ovie, UUID(uuidString: input.cardID) != nil,
          input.revision.wholeMatch(of: /[a-f0-9]{32}/) != nil else {
      throw APIClientError.invalidResponse
    }
    let url = baseURL.appending(path: "/api/mobile/v1/approvals")
      .appending(path: input.cardID).appending(path: "decision")
      .appending(queryItems: [.init(name: "workspace", value: input.workspace.rawValue)])
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.httpBody = try JSONEncoder().encode(DecisionBody(decision: input.decision, revision: input.revision))
    return request
  }

  static func decisionObservation(
    from data: Data, request: MacApprovalDecisionRequest
  ) throws -> MacApprovalPreviewObservation {
    let response = try JSONDecoder().decode(DecisionResponse.self, from: data)
    guard response.decision == request.decision,
          !response.observation.items.contains(where: { $0.id == request.cardID }) else {
      throw APIClientError.invalidResponse
    }
    return try observation(response.observation, workspace: request.workspace, sequence: request.sequence)
  }

  static func protectedEvidencePath(_ value: String?) -> String? {
    guard let value, value.wholeMatch(
      of: /\/api\/admin\/hud\/visual-qa\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9_-]{1,80}\/after/
    ) != nil else { return nil }
    return value
  }

  private static func designFramePath(cardID: String, revision: String) -> String? {
    guard UUID(uuidString: cardID) != nil,
          revision.wholeMatch(of: /[a-f0-9]{32}/) != nil else { return nil }
    return "/api/mobile/v1/approvals/\(cardID)/evidence"
  }

  static func evidenceURL(baseURL: URL, key: MacApprovalEvidenceKey) throws -> URL {
    guard key.workspace == .ovie, let path = key.path else {
      throw APIClientError.invalidResponse
    }
    if path == designFramePath(cardID: key.cardID, revision: key.revision) {
      return baseURL.appending(path: path).appending(queryItems: [
        .init(name: "workspace", value: key.workspace.rawValue),
        .init(name: "revision", value: key.revision)
      ])
    }
    guard protectedEvidencePath(path) != nil else { throw APIClientError.invalidResponse }
    return baseURL.appending(path: path)
  }

  func evidence(for key: MacApprovalEvidenceKey) async throws -> Data {
    let url = try Self.evidenceURL(baseURL: baseURL, key: key)
    return try await read(url, accepting: "image/png, image/jpeg", canExpireSession: false)
  }

  private func read(
    _ url: URL, accepting media: String, canExpireSession: Bool = true
  ) async throws -> Data {
    var request = URLRequest(url: url)
    request.httpMethod = "GET"
    request.setValue(media, forHTTPHeaderField: "Accept")
    return try await send(request, canExpireSession: canExpireSession)
  }

  private func send(
    _ request: URLRequest, canExpireSession: Bool = true,
    retry: NativeRequestAuthorization? = nil
  ) async throws -> Data {
    try Task.checkCancellation()
    let authorization = try retry ?? NativeSessionTokenStore.ownedRequestAuthorization(
      ifOwnedBy: ownership, for: userID
    )
    var authorized = request
    authorized.setValue("Bearer \(authorization.bearerToken)", forHTTPHeaderField: "Authorization")
    let (data, response) = try await session.data(for: authorized, delegate: MacApprovalRequestDelegate.shared)
    try Task.checkCancellation()
    guard let response = response as? HTTPURLResponse else { throw APIClientError.invalidResponse }
    if response.statusCode == 401, canExpireSession {
      let next = try NativeSessionTokenStore.resolveUnauthorized(
        authorizedBy: authorization, allowRetry: retry == nil
      )
      return try await send(request, canExpireSession: canExpireSession, retry: next)
    }
    _ = try NativeSessionTokenStore.ownedRequestAuthorization(ifOwnedBy: ownership, for: userID)
    if response.statusCode == 403, request.httpMethod == "POST" {
      let failure = try? JSONDecoder().decode(DecisionFailure.self, from: data)
      if failure?.error == "decision_not_supported" { throw MacApprovalDecisionError.unsupported }
      throw MacApprovalAccessDenied()
    }
    guard response.statusCode == 200 else {
      throw APIClientError.requestFailed(statusCode: response.statusCode)
    }
    NativeSessionTokenStore.refresh(from: response, authorizedBy: authorization)
    return data
  }
}

private final class MacApprovalRequestDelegate: NSObject, URLSessionTaskDelegate {
  static let shared = MacApprovalRequestDelegate()

  func urlSession(
    _: URLSession, task _: URLSessionTask, willPerformHTTPRedirection _: HTTPURLResponse,
    newRequest _: URLRequest
  ) async -> URLRequest? { nil }
}
